import { Platform } from 'react-native';

import type { VoiceCallProvider } from '@/types';
import type { IceServer } from '@/store/call/callTypes';

import { resetReconnects } from './callDebug';
import { MediaUnavailableError } from './callErrors';
import {
  ensureMicrophonePermission,
  webrtcEngine,
  type ConnectionWatcher,
  type OfferOptions,
} from './webrtcEngine';
import {
  isNativeCallsAvailable,
  hasNativeAudioRouting,
  setAudioRoute as nativeSetAudioRoute,
  setSpeakerOn as nativeSetSpeakerOn,
  stopRingback,
  twilioSetHold,
  twilioConnect,
  twilioDisconnect,
  twilioSetMuted,
  type AudioRoute,
} from '@/services/voice/chatwootCalls';

/** `earpiece` also stands for just leaving the speaker. */
export type RouteRequest = { route: AudioRoute; connection: number; at: number };

export type CallEngine = {
  whatsapp: {
    createOffer: (iceServers?: IceServer[], options?: OfferOptions) => Promise<string>;
    createAnswer: (sdpOffer: string, iceServers?: IceServer[]) => Promise<string>;
    applyAnswer: (sdpAnswer: string) => Promise<void>;
    replaceConnection: (iceServers: IceServer[], options: OfferOptions) => Promise<string>;
    watchConnection: (watcher: ConnectionWatcher) => void;
    hangup: () => Promise<void>;
  };
  twilio: {
    connect: (token: string, params: Record<string, string>) => Promise<void>;
    disconnect: () => Promise<void>;
  };
  // Ignore hangups from superseded sessions.
  hangup: (provider: VoiceCallProvider, session?: number) => Promise<void>;
  session: () => number;
  /** Changes with every new session and every replaced connection. */
  connection: () => number;
  /** How many times a route was asked for through the app. */
  routeRequests: () => number;
  /** The last of them, with the `connection()` it was made on and its time (epoch ms). */
  requestedRoute: () => RouteRequest | null;
  setMuted: (muted: boolean) => Promise<void>;
  setSpeaker: (enabled: boolean) => Promise<void>;
  setHold: (hold: boolean) => Promise<void>;
  setAudioRoute: (route: AudioRoute) => Promise<void>;
};

const unavailable = (provider: VoiceCallProvider) => async () => {
  throw new MediaUnavailableError(provider);
};

let activeProvider: VoiceCallProvider | null = null;
let session = 0;
let connection = 0;
let routeRequests = 0;
let requestedRoute: RouteRequest | null = null;
// Disconnects invalidate connects awaiting microphone permission.
let twilioStarts = 0;

export class ConnectAbandonedError extends Error {
  constructor() {
    super('The call ended while it was connecting');
    this.name = 'ConnectAbandonedError';
  }
}
const beginSession = (provider: VoiceCallProvider) => {
  activeProvider = provider;
  session += 1;
  connection += 1;
  resetReconnects();
};

export const callEngine: CallEngine = {
  whatsapp: {
    createOffer: async (iceServers, options) => {
      beginSession('whatsapp');
      return options
        ? webrtcEngine.createOffer(iceServers, options)
        : webrtcEngine.createOffer(iceServers);
    },
    createAnswer: async (sdpOffer, iceServers) => {
      beginSession('whatsapp');
      return webrtcEngine.createAnswer(sdpOffer, iceServers);
    },
    applyAnswer: sdpAnswer => webrtcEngine.applyAnswer(sdpAnswer),
    replaceConnection: async (iceServers, options) => {
      // Throws when it refuses, and then the connection is still the same one.
      const offer = webrtcEngine.replaceConnection(iceServers, options);
      connection += 1;
      return offer;
    },
    watchConnection: watcher => webrtcEngine.watchConnection(watcher),
    hangup: async () => {
      if (activeProvider === 'whatsapp') activeProvider = null;
      // Stop ringback before awaiting server requests.
      stopRingback();
      return webrtcEngine.hangup();
    },
  },
  twilio: {
    connect: async (token, params) => {
      if (!isNativeCallsAvailable()) return unavailable('twilio')();
      const attempt = ++twilioStarts;
      // Account switches can bypass launch prompts.
      await ensureMicrophonePermission();
      if (attempt !== twilioStarts) throw new ConnectAbandonedError();
      beginSession('twilio');
      webrtcEngine.abandonOpening();
      try {
        await twilioConnect(token, params);
      } catch (error) {
        activeProvider = null;
        throw error;
      }
    },
    disconnect: async () => {
      twilioStarts += 1;
      if (activeProvider === 'twilio') activeProvider = null;
      twilioDisconnect();
    },
  },
  hangup: async (provider, since) => {
    if (since !== undefined && since !== session) return;
    await (provider === 'twilio' ? callEngine.twilio.disconnect() : callEngine.whatsapp.hangup());
  },
  session: () => session,
  connection: () => connection,
  routeRequests: () => routeRequests,
  requestedRoute: () => requestedRoute,
  setMuted: async muted => {
    if (activeProvider === 'twilio') twilioSetMuted(muted);
    else await webrtcEngine.setMuted(muted);
  },
  setHold: async hold => {
    if (activeProvider === 'twilio') twilioSetHold(hold);
    else await webrtcEngine.setHold(hold);
  },
  setSpeaker: async enabled => {
    routeRequests += 1;
    requestedRoute = { route: enabled ? 'speaker' : 'earpiece', connection, at: Date.now() };
    if (activeProvider === 'twilio') nativeSetSpeakerOn(enabled);
    else await webrtcEngine.setSpeaker(enabled);
  },
  setAudioRoute: async route => {
    routeRequests += 1;
    requestedRoute = { route, connection, at: Date.now() };
    nativeSetAudioRoute(route);
    if (Platform.OS === 'android' && !hasNativeAudioRouting() && activeProvider !== 'twilio') {
      await webrtcEngine.setSpeaker(route === 'speaker');
    }
  },
};

export const activeMediaProvider = () => activeProvider;
