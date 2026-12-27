import { Platform } from 'react-native';
import { PERMISSIONS, RESULTS, request } from 'react-native-permissions';
import type { MediaStream, RTCPeerConnection } from 'react-native-webrtc';

import {
  hasNativeAudioRouting,
  startAppCallAudio,
  stopAppCallAudio,
  setSpeakerOn as nativeSetSpeakerOn,
} from '@/services/voice/chatwootCalls';
import { MicrophoneDeniedError, RelayUnavailableError } from '@/services/voice/callErrors';

import type { IceServer } from '@/store/call/callTypes';

// Imports initialize native audio machinery.
const webrtc = () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('react-native-webrtc') as typeof import('react-native-webrtc');
const inCallManager = () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (require('react-native-incall-manager') as typeof import('react-native-incall-manager')).default;

// Native routing excludes InCallManager ownership.
const usesInCallManager = () => Platform.OS === 'android' && !hasNativeAudioRouting();

// Meta does not support trickle ICE.
const ICE_GATHER_TIMEOUT_MS = 6_000;
const ICE_GATHER_EARLY_EXIT_MS = 1_500;
// Disconnections may never transition to failed.
const CONNECTION_LOST_GRACE_MS = 4_000;
const LOST_STATES: string[] = ['disconnected', 'failed', 'closed'];
const DEFAULT_ICE_SERVERS: IceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];

export type OfferOptions = { requireRelay?: boolean; iceTransportPolicy?: 'all' | 'relay' };

export type ConnectionState =
  | 'new'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'failed'
  | 'closed';
/** `released`: the session is over; nothing follows it. */
export type ConnectionWatcher = (state: ConnectionState | 'released') => void;

type Session = {
  pc: RTCPeerConnection;
  /** `pc` was closed to be replaced, or its replacement failed; the session goes on. */
  isPcClosed: boolean;
  watcher: ConnectionWatcher | null;
  lostTimer: ReturnType<typeof setTimeout> | null;
  /** Settles an open replacement at once. */
  overtake: (() => void) | null;
  localStream: MediaStream;
  remoteStreams: MediaStream[];
  muted: boolean;
  held: boolean;
  audioToken: string | null;
};

const applyTrackState = (current: Session) => {
  current.localStream.getAudioTracks().forEach(track => {
    track.enabled = !current.muted && !current.held;
  });
  current.remoteStreams.forEach(stream =>
    stream.getAudioTracks().forEach(track => {
      track.enabled = !current.held;
    }),
  );
};

let session: Session | null = null;
let pendingMuted = false;

const isCurrent = (owner: Session, pc: RTCPeerConnection) =>
  session === owner && owner.pc === pc && !owner.isPcClosed;

const clearLostTimer = (owner: Session) => {
  if (owner.lostTimer) clearTimeout(owner.lostTimer);
  owner.lostTimer = null;
};

let onConnectionLost: (() => void) | null = null;

export const setWebrtcConnectionLostHandler = (handler: (() => void) | null) => {
  onConnectionLost = handler;
};

let onConnected: (() => void) | null = null;

/** Called when a connection is made for the first time, not when it recovers. */
export const setWebrtcConnectedHandler = (handler: (() => void) | null) => {
  onConnected = handler;
};

let onMicrophoneGranted: (() => void) | null = null;

export const setMicrophoneGrantedHandler = (handler: (() => void) | null) => {
  onMicrophoneGranted = handler;
};

export const ensureMicrophonePermission = async () => {
  const microphone =
    Platform.OS === 'ios' ? PERMISSIONS.IOS.MICROPHONE : PERMISSIONS.ANDROID.RECORD_AUDIO;
  const status = await request(microphone);
  if (status !== RESULTS.GRANTED) throw new MicrophoneDeniedError();
  onMicrophoneGranted?.();
  // Bluetooth denial leaves phone routes available.
  if (Platform.OS === 'android' && Number(Platform.Version) >= 31) {
    await request(PERMISSIONS.ANDROID.BLUETOOTH_CONNECT).catch(() => {});
  }
};

// The library updates the local description before it reports a candidate.
const hasRelay = (pc: RTCPeerConnection) => !!pc.localDescription?.sdp?.includes('typ relay');

const waitForIceGatheringComplete = (pc: RTCPeerConnection, requireRelay = false) =>
  new Promise<void>(resolve => {
    if (pc.iceGatheringState === 'complete') {
      resolve();
      return;
    }
    let hasReflexive = false;
    let earlyWindowPassed = false;
    const finish = () => {
      clearTimeout(timer);
      clearTimeout(earlyTimer);
      pc.onicegatheringstatechange = null;
      pc.onicecandidate = null;
      resolve();
    };
    const timer = setTimeout(finish, ICE_GATHER_TIMEOUT_MS);
    const earlyTimer = setTimeout(() => {
      earlyWindowPassed = true;
      if (requireRelay ? hasRelay(pc) : hasReflexive) finish();
    }, ICE_GATHER_EARLY_EXIT_MS);
    pc.onicecandidate = (event: unknown) => {
      const candidate = (event as { candidate?: { candidate?: string } }).candidate?.candidate;
      if (candidate && (candidate.includes('typ srflx') || candidate.includes('typ relay'))) {
        hasReflexive = true;
      }
      if (requireRelay && earlyWindowPassed && hasRelay(pc)) finish();
    };
    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === 'complete') finish();
    };
  });

// It runs inside `teardown`, which must finish, and before the next call opens.
const notifyReleased = (watcher: ConnectionWatcher | null) => {
  try {
    watcher?.('released');
  } catch {
    if (__DEV__) console.log('[call] connection watcher failed on release');
  }
};

const release = ({ pc, isPcClosed, localStream }: Session) => {
  localStream.getTracks().forEach(track => track.stop());
  if (!isPcClosed) pc.close();
};

const teardown = (only?: Session) => {
  if (!session || (only && session !== only)) return;
  const current = session;
  session = null;
  try {
    release(current);
  } finally {
    if (current.audioToken) stopAppCallAudio(current.audioToken);
    if (Platform.OS === 'ios') inCallManager().setForceSpeakerphoneOn(false);
    if (usesInCallManager()) {
      inCallManager().setForceSpeakerphoneOn(false);
      inCallManager().stop();
    }
    current.overtake?.();
    notifyReleased(current.watcher);
  }
};

let opening = 0;
let openingAudioToken: string | null = null;
const releaseOpeningAudio = () => {
  if (openingAudioToken) stopAppCallAudio(openingAudioToken);
  openingAudioToken = null;
};
const abandonOpening = () => {
  opening += 1;
  pendingMuted = false;
  releaseOpeningAudio();
};

const createConnection = (
  iceServers: IceServer[],
  iceTransportPolicy?: OfferOptions['iceTransportPolicy'],
) =>
  new (webrtc().RTCPeerConnection)({
    // WebRTC mutates supplied ICE server objects.
    iceServers: iceServers.map(server => ({ ...server })),
    ...(iceTransportPolicy && { iceTransportPolicy }),
  });

const wireConnection = (owner: Session, pc: RTCPeerConnection) => {
  pc.ontrack = (event: unknown) => {
    if (!isCurrent(owner, pc)) return;
    const streams = (event as { streams?: MediaStream[] }).streams || [];
    owner.remoteStreams.push(...streams);
    applyTrackState(owner);
  };
  pc.oniceconnectionstatechange = () => {
    if (__DEV__) console.log(`[call] ice connection: ${pc.iceConnectionState}`);
  };
  let hasConnected = false;
  pc.onconnectionstatechange = () => {
    if (__DEV__) console.log(`[call] connection: ${pc.connectionState}`);
    if (!isCurrent(owner, pc)) return;
    const state = pc.connectionState;
    const { watcher } = owner;
    if (state === 'connected' && !hasConnected) {
      hasConnected = true;
      onConnected?.();
    }
    if (watcher) {
      // The connected handler may have ended the session or set another watcher.
      if (isCurrent(owner, pc) && owner.watcher === watcher) watcher(state);
      return;
    }
    if (state === 'connected' || state === 'connecting') {
      clearLostTimer(owner);
      return;
    }
    if (!LOST_STATES.includes(state)) return;
    if (owner.lostTimer) return;
    // Transient WebRTC failures can recover.
    owner.lostTimer = setTimeout(() => {
      owner.lostTimer = null;
      if (!isCurrent(owner, pc)) return;
      if (LOST_STATES.includes(pc.connectionState)) onConnectionLost?.();
    }, CONNECTION_LOST_GRACE_MS);
  };
};

const openSession = async (
  iceServers?: IceServer[],
  iceTransportPolicy?: OfferOptions['iceTransportPolicy'],
): Promise<Session> => {
  opening += 1;
  const attempt = opening;
  pendingMuted = false;
  teardown();
  releaseOpeningAudio();
  await ensureMicrophonePermission();
  if (attempt !== opening) throw new Error('Superseded by a newer call');
  const pc = createConnection(
    iceServers?.length ? iceServers : DEFAULT_ICE_SERVERS,
    iceTransportPolicy,
  );
  const audioToken = Platform.OS === 'android' ? startAppCallAudio() : null;
  openingAudioToken = audioToken;
  let localStream: MediaStream | undefined;
  try {
    const stream = await webrtc().mediaDevices.getUserMedia({ audio: true, video: false });
    localStream = stream;
    if (attempt !== opening) throw new Error('Superseded by a newer call');
    stream.getTracks().forEach(track => pc.addTrack(track, stream));

    const next: Session = {
      pc,
      isPcClosed: false,
      watcher: null,
      lostTimer: null,
      overtake: null,
      localStream,
      remoteStreams: [],
      muted: pendingMuted,
      held: false,
      audioToken,
    };
    pendingMuted = false;
    applyTrackState(next);
    wireConnection(next, pc);
    // Android playback requires communication audio focus.
    if (usesInCallManager()) inCallManager().start({ media: 'audio', auto: false });
    session = next;
    if (openingAudioToken === audioToken) openingAudioToken = null;
    return next;
  } catch (error) {
    if (audioToken) stopAppCallAudio(audioToken);
    if (openingAudioToken === audioToken) openingAudioToken = null;
    localStream?.getTracks().forEach(track => track.stop());
    pc.close();
    throw error;
  }
};

const localSdp = (pc: RTCPeerConnection) => {
  const sdp = pc.localDescription?.sdp;
  if (!sdp) throw new Error('No local description');
  return sdp;
};

const gatherOffer = async (owner: Session, pc: RTCPeerConnection, requireRelay?: boolean) => {
  const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: false });
  await pc.setLocalDescription(offer);
  await waitForIceGatheringComplete(pc, requireRelay);
  if (requireRelay && !isCurrent(owner, pc)) throw new Error('Superseded by a newer call');
  if (requireRelay && !hasRelay(pc)) throw new RelayUnavailableError();
  return localSdp(pc);
};

const openReplacement = async (owner: Session, iceServers: IceServer[], options: OfferOptions) => {
  owner.overtake?.();
  owner.overtake = null;
  clearLostTimer(owner);
  // Never two live connections.
  if (!owner.isPcClosed) {
    owner.isPcClosed = true;
    owner.pc.close();
  }
  owner.remoteStreams = [];
  const pc = createConnection(iceServers, options.iceTransportPolicy);
  owner.pc = pc;
  owner.isPcClosed = false;
  try {
    wireConnection(owner, pc);
    owner.localStream.getTracks().forEach(track => pc.addTrack(track, owner.localStream));
    const overtaken = new Promise<never>((_, reject) => {
      owner.overtake = () => reject(new Error('Superseded by a newer call'));
    });
    const sdp = await Promise.race([gatherOffer(owner, pc, options.requireRelay), overtaken]);
    if (!isCurrent(owner, pc)) throw new Error('Superseded by a newer call');
    return sdp;
  } catch (error) {
    // Whoever overtook this attempt has already closed its connection.
    if (isCurrent(owner, pc)) {
      owner.isPcClosed = true;
      pc.close();
    }
    throw error;
  }
};

export const webrtcEngine = {
  async createAnswer(sdpOffer: string, iceServers?: IceServer[]) {
    const opened = await openSession(iceServers);
    const { pc } = opened;
    try {
      await pc.setRemoteDescription(
        new (webrtc().RTCSessionDescription)({ type: 'offer', sdp: sdpOffer }),
      );
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitForIceGatheringComplete(pc);
      return localSdp(pc);
    } catch (error) {
      teardown(opened);
      throw error;
    }
  },

  async createOffer(iceServers?: IceServer[], options: OfferOptions = {}) {
    const { requireRelay, iceTransportPolicy } = options;
    if (requireRelay && !iceServers?.length) throw new RelayUnavailableError();
    const opened = await openSession(iceServers, iceTransportPolicy);
    const { pc } = opened;
    try {
      return await gatherOffer(opened, pc, requireRelay);
    } catch (error) {
      // A replaced connection must not end the session.
      if (isCurrent(opened, pc)) teardown(opened);
      throw error;
    }
  },

  /**
   * New connection for the current session: same microphone track, audio route and mute.
   * Throws at once, before it touches anything, when it cannot replace.
   */
  replaceConnection(iceServers: IceServer[], options: OfferOptions): Promise<string> {
    if (!session) throw new Error('No call in progress');
    if (!iceServers.length) throw new RelayUnavailableError();
    return openReplacement(session, iceServers, options);
  },

  /** For the current session, replacements included; it no longer reports a lost connection. */
  watchConnection(watcher: ConnectionWatcher) {
    if (!session) {
      watcher('released');
      return;
    }
    session.watcher = watcher;
    clearLostTimer(session);
    watcher(session.isPcClosed ? 'closed' : session.pc.connectionState);
  },

  async applyAnswer(sdpAnswer: string) {
    if (!session) throw new Error('No call in progress');
    await session.pc.setRemoteDescription(
      new (webrtc().RTCSessionDescription)({ type: 'answer', sdp: sdpAnswer }),
    );
  },

  async hangup() {
    abandonOpening();
    teardown();
  },

  abandonOpening() {
    abandonOpening();
  },

  async setMuted(muted: boolean) {
    if (!session) {
      pendingMuted = muted;
      return;
    }
    session.muted = muted;
    applyTrackState(session);
  },

  async setHold(hold: boolean) {
    if (!session) return;
    session.held = hold;
    applyTrackState(session);
  },

  async setSpeaker(enabled: boolean) {
    if (Platform.OS === 'android') nativeSetSpeakerOn(enabled);
    if (Platform.OS === 'ios' || usesInCallManager())
      inCallManager().setForceSpeakerphoneOn(enabled);
  },

  hasConnectionFailed: () => session?.pc.connectionState === 'failed',

  // Android can overwrite initial route requests.
  ensureAudioRoute(speakerOn: boolean) {
    if (Platform.OS !== 'android' || hasNativeAudioRouting()) return;
    const forSession = session;
    if (!forSession) return;
    const apply = () => {
      if (session !== forSession) return;
      if (usesInCallManager()) {
        inCallManager().start({ media: 'audio', auto: false });
        inCallManager().setForceSpeakerphoneOn(speakerOn);
      }
      nativeSetSpeakerOn(speakerOn);
    };
    apply();
    setTimeout(apply, 800);
  },

  /** Carries addresses: pass it through `toCallStats` before showing or logging it. */
  async rawStats(): Promise<Map<string, Record<string, unknown>> | null> {
    if (!session) return null;
    return (await session.pc.getStats()) as Map<string, Record<string, unknown>>;
  },

  async connectionReport() {
    if (!session) return null;
    const stats = await session.pc.getStats();
    const report: Record<string, unknown> = {
      ice: session.pc.iceConnectionState,
      connection: session.pc.connectionState,
    };
    stats.forEach((entry: Record<string, unknown>) => {
      if (entry.type === 'candidate-pair' && (entry.selected || entry.nominated)) {
        report.pair = {
          state: entry.state,
          local: entry.localCandidateId,
          remote: entry.remoteCandidateId,
        };
      }
      if (entry.type === 'local-candidate' || entry.type === 'remote-candidate') {
        report[`${entry.type}:${entry.id}`] =
          `${entry.candidateType} ${entry.protocol} ${entry.address ?? entry.ip}:${entry.port}`;
      }
      if (entry.type === 'inbound-rtp' && entry.kind === 'audio') {
        report.inboundBytes = entry.bytesReceived;
      }
      if (entry.type === 'outbound-rtp' && entry.kind === 'audio') {
        report.outboundBytes = entry.bytesSent;
      }
    });
    return report;
  },
};
