import NetInfo from '@react-native-community/netinfo';
import type { MediaStream, RTCPeerConnection } from 'react-native-webrtc';

import type { AppDispatch } from '@/store';
import { store } from '@/store';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import { attachCallSessionCore } from '@/services/voice/callSessionCore';
import { callEngine } from '@/services/voice/callEngine';
import { trackJoin } from '@/services/voice/pendingJoins';
import { showToast as toast } from '@/utils/toastUtils';

import nativeModule from '../../../../modules/chatwoot-calls/src/ChatwootCallsModule';
import { arqosCallHandlers } from '../arqosCallHandlers';
import { selectIsReconnecting } from '../arqosReconnectSlice';
import { callActions } from '../callActions';
import { addCall, clearActiveCall, clearLocalCall, setMuted, setSystemUuid } from '../callSlice';

// The real engine, session core and store: what one call does from the answer to its end.
jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  const arqosReconnect = require('@/store/call/arqosReconnectSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const signedIn = { user: { id: 1, account_id: 3, accounts: [] } };
  const appReducer = combineReducers({
    calls,
    arqosReconnect,
    auth: (state: object = signedIn, action: { type: string }) =>
      action.type === 'auth/logout' ? { user: null } : state,
  });
  return {
    store: configureStore({
      reducer: (state: object | undefined, action: { type: string }) =>
        appReducer(['test/reset', 'auth/logout'].includes(action.type) ? undefined : state, action),
    }),
  };
});
jest.mock('react-native-webrtc');
jest.mock('react-native-incall-manager', () => ({
  default: { setForceSpeakerphoneOn: jest.fn(), start: jest.fn(), stop: jest.fn() },
}));
jest.mock('react-native-device-info', () => ({ isEmulatorSync: () => false }));
let mockUuids = 0;
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => `offer-${++mockUuids}`) }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/utils/subscriptionDeviceId', () => ({
  getSubscriptionDeviceId: jest.fn(async () => 'app:this-phone'),
}));
jest.mock('@/services/voice/callerInfo', () => ({
  selectCallerInfo: () => ({ name: 'Ana', phone: '', inboxName: '', avatar: '' }),
}));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: {
    rtcConfig: jest.fn(),
    rtcOffer: jest.fn(),
    acceptRtc: jest.fn(),
    preAccept: jest.fn(),
    accept: jest.fn(),
    pass: jest.fn(),
    terminate: jest.fn(),
    callState: jest.fn(),
    resetRtcConfig: jest.fn(),
  },
}));
jest.mock('../../../../modules/chatwoot-calls/src/ChatwootCallsModule', () => ({
  __esModule: true,
  default: {
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    getPendingCalls: jest.fn(() => []),
    callKitEndCall: jest.fn(),
    reportCallState: jest.fn(),
    takePendingCallAction: jest.fn(() => null),
    twilioDisconnect: jest.fn(),
  },
}));

const CONNECTION_LOST = 'CONVERSATION.CALLS.ARQOS.CONNECTION_LOST';
const SERVERS = [{ urls: 'turn:turn.test', username: 'u', credential: 'c' }];
const WIFI = { type: 'wifi', isConnected: true };
const CELLULAR = { type: 'cellular', isConnected: true };
const OFFLINE = { type: 'none', isConnected: false };

const webrtc = jest.requireMock<typeof import('react-native-webrtc')>('react-native-webrtc');
const service = ArqosCallService as jest.Mocked<typeof ArqosCallService>;
const native = nativeModule as unknown as Record<string, jest.Mock>;
const addNetworkListener = NetInfo.addEventListener as jest.Mock;
const showToast = toast as jest.MockedFunction<typeof toast>;
const run = store.dispatch as AppDispatch;

class FakeConnection {
  iceGatheringState = 'gathering';
  connectionState = 'new';
  localDescription: { type: string; sdp: string } | null = null;
  onicegatheringstatechange: (() => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  isOpen = true;
  addTrack = jest.fn();
  setRemoteDescription = jest.fn(async () => {});

  constructor(readonly index: number) {}

  close() {
    this.isOpen = false;
  }

  async createOffer() {
    return { type: 'offer', sdp: `v=0 ${this.index}` };
  }

  async createAnswer() {
    return { type: 'answer', sdp: `v=0 ${this.index}` };
  }

  async setLocalDescription({ type, sdp }: { type: string; sdp: string }) {
    this.localDescription = {
      type,
      sdp: `${sdp}\r\na=candidate:3 1 udp 1 203.0.113.1 5 typ relay`,
    };
    if (!isGatheringHeld) this.complete();
  }

  complete() {
    this.iceGatheringState = 'complete';
    this.onicegatheringstatechange?.();
  }

  change(state: string) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
}

let connections: FakeConnection[];
let mostOpen: number;
let isGatheringHeld: boolean;
let track: { enabled: boolean; stop: jest.Mock };
let network: (state: object) => void;
let detach: () => void;
let sid = '';
let calls = 0;

const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const last = () => connections[connections.length - 1];
const open = () => connections.filter(({ isOpen }) => isOpen).length;
const state = () => store.getState().calls;
const isReconnecting = () => selectIsReconnecting(store.getState(), sid);
const offers = () => service.rtcOffer.mock.calls.length;
const terminates = () => service.terminate.mock.calls.length;
const notices = () => showToast.mock.calls.map(([{ message }]) => message);

const answer = async (media?: 'wzz') => {
  calls += 1;
  sid = `call.${calls}`;
  run(
    addCall({
      callSid: sid,
      backend: 'arqos',
      provider: 'whatsapp',
      callDirection: 'inbound',
      inboxId: 7,
      accountId: 3,
      conversationDisplayId: 42,
      ringExpiresAt: Date.now() + 15_000,
      ...(media ? { media } : { sdpOffer: 'v=0 offer' }),
    }),
  );
  // As CallKit names it.
  run(setSystemUuid({ callSid: sid, systemUuid: `uuid.${calls}` }));
  const joining = trackJoin(sid, run(callActions.joinCall(sid)).unwrap());
  await advance(0);
  last().change('connected');
  await advance(200);
  await expect(joining).resolves.toEqual({ status: 'joined' });
  expect(state().calls[0].isActive).toBe(true);
};

const expectReleased = () => {
  expect(state().calls).toEqual([]);
  expect(open()).toBe(0);
  expect(track.stop).toHaveBeenCalled();
  expect(isReconnecting()).toBe(false);
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  connections = [];
  mostOpen = 0;
  isGatheringHeld = false;
  track = { enabled: true, stop: jest.fn() };
  jest.spyOn(webrtc, 'RTCPeerConnection').mockImplementation(() => {
    const pc = new FakeConnection(connections.length + 1);
    connections.push(pc);
    mostOpen = Math.max(mostOpen, open());
    return pc as unknown as RTCPeerConnection;
  });
  jest.spyOn(webrtc.mediaDevices, 'getUserMedia').mockImplementation(
    async () =>
      ({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      }) as unknown as MediaStream,
  );
  addNetworkListener.mockReset().mockImplementation(listener => {
    network = listener;
    listener(WIFI);
    return () => {
      network = () => {};
    };
  });
  service.rtcConfig.mockReset().mockResolvedValue({ enabled: true, iceServers: SERVERS });
  service.rtcOffer.mockReset().mockResolvedValue('v=0 answer');
  service.acceptRtc.mockReset().mockResolvedValue('active');
  service.terminate.mockReset().mockResolvedValue(undefined);
  run({ type: 'test/reset' });
  detach = attachCallSessionCore();
});

afterEach(async () => {
  await run(callActions.endLocalCalls());
  detach();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('goes on after a change from Wi-Fi to cellular', async () => {
  await answer('wzz');
  await advance(30_000);
  run(setMuted(true));
  const before = state().calls;
  network(CELLULAR);
  expect(isReconnecting()).toBe(true);
  await advance(100);
  expect(connections).toHaveLength(2);
  expect(offers()).toBe(2);
  expect(last().setRemoteDescription).toHaveBeenCalledTimes(1);
  last().change('connected');
  await advance(60_000);

  expect(isReconnecting()).toBe(false);
  expect(last().connectionState).toBe('connected');
  expect(mostOpen).toBe(1);
  expect(open()).toBe(1);
  expect(track.stop).not.toHaveBeenCalled();
  expect(track.enabled).toBe(false);
  // The same array, and with it `activeSince`: `useSystemCallBridge` has nothing to report.
  expect(state().calls).toBe(before);
  expect(state().calls[0].activeSince).toEqual(expect.any(Number));
  expect(native.callKitEndCall).not.toHaveBeenCalled();
  expect(native.reportCallState.mock.calls).toEqual([['connected', sid]]);
  expect(terminates()).toBe(0);
  expect(notices()).toEqual([]);
});

it('ends 20 seconds after a loss without a network', async () => {
  await answer('wzz');
  network(OFFLINE);
  last().change('failed');
  await advance(4_000);
  expect(state().calls).toHaveLength(1);
  await advance(15_900);
  expect(state().calls).toHaveLength(1);
  expect(terminates()).toBe(0);
  await advance(100);
  expectReleased();
  expect(terminates()).toBe(1);
  await advance(60_000);
  expect(terminates()).toBe(1);
  expect(offers()).toBe(1);
  expect(connections).toHaveLength(1);
  expect(notices()).toEqual([CONNECTION_LOST]);
});

describe('in the middle of a reconnect', () => {
  // Each stops the attempt at one point; the result lets it go on.
  const holdRequest = (request: 'rtcConfig' | 'rtcOffer', value: unknown) => () => {
    let settle!: () => void;
    const held = new Promise(resolve => {
      settle = () => resolve(value);
    });
    service[request].mockReturnValueOnce(held as Promise<never>);
    network(CELLULAR);
    return settle;
  };
  const moments: [string, () => () => void][] = [
    ['rtc_config', holdRequest('rtcConfig', { enabled: true, iceServers: SERVERS })],
    [
      'the candidates',
      () => {
        isGatheringHeld = true;
        network(CELLULAR);
        return () => last().complete();
      },
    ],
    ['rtc_offer', holdRequest('rtcOffer', 'v=0 answer')],
    [
      'the connection',
      () => {
        network(CELLULAR);
        return () => last().change('connected');
      },
    ],
    [
      'the next attempt',
      () => {
        service.rtcOffer.mockRejectedValueOnce({ response: { status: 502 } });
        network(CELLULAR);
        return () => {};
      },
    ],
    [
      'the network',
      () => {
        network(OFFLINE);
        return () => network(CELLULAR);
      },
    ],
  ];
  const ends: [string, number, () => void][] = [
    ['End', 1, () => run(callActions.endCall())],
    [
      '`terminated`',
      0,
      () => {
        const event = { call_id: sid, conversation_id: 42, account_id: 3, status: 'completed' };
        // As the realtime connector does.
        arqosCallHandlers.terminated(store, event, callSid => {
          callEngine.hangup('whatsapp').catch(() => {});
          run(clearActiveCall());
          run(clearLocalCall(callSid));
        });
      },
    ],
    ['a logout', 0, () => run({ type: 'auth/logout' })],
  ];
  const table = ends.flatMap(([end, sent, finish]) =>
    moments.map(([moment, hold]) => [end, moment, sent, finish, hold] as const),
  );

  it.each(table)('%s while waiting for %s leaves nothing', async (_e, _m, sent, finish, hold) => {
    await answer('wzz');
    const goOn = hold();
    await advance(100);
    expect(isReconnecting()).toBe(true);
    const before = { offers: offers(), connections: connections.length };
    finish();
    await advance(0);
    expectReleased();
    goOn();
    await advance(60_000);
    expectReleased();
    expect({ offers: offers(), connections: connections.length }).toEqual(before);
    expect(mostOpen).toBe(1);
    expect(terminates()).toBe(sent);
    expect(notices()).toEqual([]);
  });
});

it('releases the microphone at once when End gets no response', async () => {
  await answer('wzz');
  network(CELLULAR);
  await advance(100);
  service.terminate.mockReturnValueOnce(new Promise(() => {}));
  run(callActions.endCall());
  await advance(0);
  expectReleased();
  expect(terminates()).toBe(1);
});

it('ends a Meta call 4 seconds after the loss, without following the network', async () => {
  await answer();
  last().change('disconnected');
  await advance(3_999);
  expect(state().calls).toHaveLength(1);
  await advance(1);
  expectReleased();
  expect(terminates()).toBe(1);
  expect(service.rtcOffer).not.toHaveBeenCalled();
  expect(addNetworkListener).not.toHaveBeenCalled();
});
