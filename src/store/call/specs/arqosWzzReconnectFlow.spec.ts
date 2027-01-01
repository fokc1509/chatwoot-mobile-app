import NetInfo from '@react-native-community/netinfo';
import type { MediaStream, RTCPeerConnection } from 'react-native-webrtc';

import type { AppDispatch } from '@/store';
import { store } from '@/store';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import { attachCallSessionCore } from '@/services/voice/callSessionCore';
import { callEngine } from '@/services/voice/callEngine';
import { trackJoin } from '@/services/voice/pendingJoins';
import { systemCall } from '@/services/voice/systemCall';
import { showToast as toast } from '@/utils/toastUtils';

import nativeModule from '../../../../modules/chatwoot-calls/src/ChatwootCallsModule';
import { arqosCallHandlers } from '../arqosCallHandlers';
import { arqosOutboundActions, checkOutboundPickup } from '../arqosOutboundActions';
import { selectIsReconnecting } from '../arqosReconnectSlice';
import { callActions } from '../callActions';
import {
  addCall,
  clearActiveCall,
  clearLocalCall,
  setMuted,
  setSpeakerOn,
  setSystemUuid,
} from '../callSlice';

// The real engine, session core and store: what one call does from the answer to its end.
jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  const arqosReconnect = require('@/store/call/arqosReconnectSlice').default;
  const arqosPermissions = require('@/store/call/arqosPermissionSlice').default;
  const arqosConverters = require('@/store/call/arqosConverterSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const inboxes = {
    ids: [7],
    entities: { 7: { id: 7, callingEnabled: true, whatsappCallingConfig: { provider: 'wzz' } } },
  };
  const signedIn = { user: { id: 1, account_id: 3, accounts: [] } };
  const appReducer = combineReducers({
    calls,
    arqosReconnect,
    arqosPermissions,
    arqosConverters,
    inboxes: (state: object = inboxes) => state,
    conversations: (state: object = { ids: [], entities: {} }) => state,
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
    rtcStatus: jest.fn(),
    connect: jest.fn(),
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
const ENDED = 'CONVERSATION.CALLS.ARQOS.ENDED';
const NO_ANSWER = 'CONVERSATION.CALLS.ARQOS.NO_ANSWER';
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

/** Calls the contact, whose phone then rings. */
const place = async ({ hasAudio = true } = {}) => {
  calls += 1;
  sid = `call.${calls}`;
  service.connect.mockResolvedValueOnce({
    kind: 'ringing',
    callId: sid,
    inboxId: 7,
    line: 'primary',
    provider: 'wzz',
    hasPickupEvent: true,
  });
  const target = { accountId: 3, conversationDisplayId: 42, inboxId: 7 };
  const starting = run(arqosOutboundActions.start(target)).unwrap();
  await advance(0);
  await expect(starting).resolves.toBe('ringing');
  if (hasAudio) last().change('connected');
  await advance(0);
  expect(state().calls).toEqual([expect.objectContaining({ callSid: sid, isActive: false })]);
};

const accepted = () =>
  arqosCallHandlers.accepted(store, { call_id: sid, account_id: 3, conversation_id: 42 });

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
};
const holdOffer = () => {
  const held = deferred<string>();
  service.rtcOffer.mockReturnValueOnce(held.promise);
  return held;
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
  service.rtcStatus.mockReset().mockResolvedValue('ringing');
  service.connect.mockReset();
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

  it.each(table)(
    '%s while the contact rings, waiting for %s',
    async (end, _m, sent, finish, hold) => {
      await place();
      const goOn = hold();
      await advance(100);
      expect(isReconnecting()).toBe(true);
      const requests = () => [offers(), connections.length, service.rtcStatus.mock.calls.length];
      const before = requests();
      // What the red button does while it rings.
      if (end === 'End') systemCall.end(store, state().calls[0]);
      else finish();
      await advance(0);
      expectReleased();
      goOn();
      accepted();
      await advance(60_000);
      expectReleased();
      expect(requests()).toEqual(before);
      expect(mostOpen).toBe(1);
      expect(terminates()).toBe(sent);
      expect(notices()).toEqual(end === '`terminated`' ? [ENDED] : []);
    },
  );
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
  const flags = new Set<boolean>();
  const unsubscribe = store.subscribe(() => flags.add(isReconnecting()));
  await answer();
  last().change('disconnected');
  await advance(3_999);
  expect(state().calls).toHaveLength(1);
  expect(isReconnecting()).toBe(false);
  await advance(1);
  unsubscribe();
  expectReleased();
  expect([...flags]).toEqual([false]);
  expect(terminates()).toBe(1);
  expect(service.rtcOffer).not.toHaveBeenCalled();
  expect(addNetworkListener).not.toHaveBeenCalled();
});

describe('a call that the user placed', () => {
  const since = () => state().calls[0]?.activeSince;
  const polls = () => service.rtcStatus.mock.calls.length;
  const activations = () =>
    native.reportCallState.mock.calls.filter(([name]) => name === 'connected').length;

  it('goes on ringing after a reconnect, still for 60 seconds in all', async () => {
    await place();
    await advance(30_000);
    last().change('failed');
    expect(isReconnecting()).toBe(true);
    await advance(100);
    last().change('connected');
    await advance(0);
    expect(isReconnecting()).toBe(false);
    expect(connections).toHaveLength(2);
    const before = polls();
    await advance(20_000);
    expect(polls() - before).toBe(5);
    await advance(9_899);
    expect(state().calls[0]).toMatchObject({ callSid: sid, isActive: false });
    expect(terminates()).toBe(0);
    await advance(1);
    expectReleased();
    expect(terminates()).toBe(1);
    expect(notices()).toEqual([NO_ANSWER]);
  });

  it('is over 60 seconds after its start in the middle of a reconnect too', async () => {
    await place();
    await advance(50_000);
    network(OFFLINE);
    await advance(9_999);
    expect(isReconnecting()).toBe(true);
    await advance(1);
    expectReleased();
    await advance(60_000);
    expect(terminates()).toBe(1);
    expect(offers()).toBe(1);
    expect(notices()).toEqual([NO_ANSWER]);
  });

  describe('whose 60 seconds end while the state cannot be asked for', () => {
    /** At 60 s, with the network gone since 45 s. */
    const ringOffline = async () => {
      await place();
      await advance(45_000);
      service.rtcStatus.mockRejectedValue(new Error('Network Error'));
      network(OFFLINE);
      await advance(15_000);
      expect(state().calls[0]).toMatchObject({ callSid: sid, isActive: false });
      expect(isReconnecting()).toBe(true);
      expect(terminates()).toBe(0);
    };
    const reconnect = async () => {
      network(CELLULAR);
      await advance(100);
      last().change('connected');
    };

    it('is active when the state then says that the contact picked up', async () => {
      await ringOffline();
      const before = polls();
      await advance(2_000);
      expect(polls()).toBe(before);
      service.rtcStatus.mockResolvedValue('active');
      await reconnect();
      await advance(1_000);
      expect(state().calls[0].isActive).toBe(true);
      await advance(120_000);
      expect(state().calls[0].isActive).toBe(true);
      expect(polls()).toBe(before + 1);
      expect(terminates()).toBe(0);
      expect(notices()).toEqual([]);
    });

    it.each([
      ['says that it still rings', () => service.rtcStatus.mockResolvedValue('ringing')],
      ['cannot be asked for again', () => {}],
    ])('ends unanswered when the state then %s', async (_, prepare) => {
      await ringOffline();
      const before = polls();
      await advance(2_000);
      prepare();
      await reconnect();
      await advance(1_000);
      expectReleased();
      await advance(60_000);
      expect(polls()).toBe(before + 1);
      expect(terminates()).toBe(1);
      expect(notices()).toEqual([NO_ANSWER]);
    });

    it('ends as a lost connection when the network does not return', async () => {
      await ringOffline();
      await advance(4_999);
      expect(state().calls).toHaveLength(1);
      await advance(1);
      expectReleased();
      const before = polls();
      await advance(60_000);
      expect(polls()).toBe(before);
      expect(terminates()).toBe(1);
      expect(notices()).toEqual([CONNECTION_LOST]);
    });

    it('takes the event of a pickup that comes meanwhile', async () => {
      await ringOffline();
      const before = polls();
      accepted();
      expect(state().calls[0].isActive).toBe(true);
      await reconnect();
      await advance(120_000);
      expect(state().calls[0].isActive).toBe(true);
      expect(polls()).toBe(before);
      expect(notices()).toEqual([]);
    });

    it('asks again when the reconnect ended before the request failed', async () => {
      await place();
      await advance(45_500);
      service.rtcStatus.mockRejectedValue(new Error('Network Error'));
      network(OFFLINE);
      await advance(14_000);
      // Only the request made at 60 s is slow to fail.
      const lost = deferred<'ringing'>();
      service.rtcStatus.mockReturnValue(lost.promise);
      await advance(500);
      await reconnect();
      await advance(3_000);
      expect(isReconnecting()).toBe(false);
      service.rtcStatus.mockResolvedValue('active');
      lost.reject(new Error('timeout'));
      await advance(5_000);
      expect(state().calls[0].isActive).toBe(true);
      expect(terminates()).toBe(0);
    });

    // The connected handler does not run for it.
    it('asks again when the old connection recovers by itself', async () => {
      await place();
      await advance(50_000);
      service.rtcConfig.mockReturnValueOnce(new Promise(() => {}));
      service.rtcStatus.mockRejectedValue(new Error('timeout'));
      last().change('failed');
      await advance(12_000);
      expect(isReconnecting()).toBe(true);
      service.rtcStatus.mockResolvedValue('ringing');
      last().change('connected');
      expect(isReconnecting()).toBe(false);
      await advance(1_000);
      expectReleased();
      expect(connections).toHaveLength(1);
      expect(terminates()).toBe(1);
      expect(notices()).toEqual([NO_ANSWER]);
    });

    it.each([
      ['End', 1, () => systemCall.end(store, state().calls[0])],
      ['a logout', 0, () => run({ type: 'auth/logout' })],
    ])('asks nothing more after %s', async (_, sent, finish) => {
      await ringOffline();
      const before = polls();
      finish();
      await advance(0);
      expectReleased();
      await reconnect();
      await advance(60_000);
      expect(polls()).toBe(before);
      expect(terminates()).toBe(sent);
      expect(notices()).toEqual([]);
    });
  });

  it('asks for the pickup one request at a time across a reconnect', async () => {
    const slow = deferred<'ringing'>();
    service.rtcStatus.mockReturnValueOnce(slow.promise);
    await place();
    network(CELLULAR);
    await advance(100);
    last().change('connected');
    await advance(8_000);
    expect(polls()).toBe(1);
    slow.resolve('ringing');
    await advance(4_000);
    expect(polls()).toBe(2);
  });

  describe('picked up during a reconnect', () => {
    const pickups: [string, () => unknown][] = [
      ['the event', accepted],
      [
        'the state asked for',
        () => {
          service.rtcStatus.mockResolvedValue('active');
          return advance(1_900);
        },
      ],
      [
        'the return of the socket',
        () => {
          service.rtcStatus.mockResolvedValue('active');
          return checkOutboundPickup(store);
        },
      ],
    ];

    it.each(pickups)('is active from then on: told by %s', async (_, pickUp) => {
      await place();
      await advance(10_000);
      // 1.9 s before the state is asked for again.
      const offer = holdOffer();
      network(CELLULAR);
      await advance(100);
      await pickUp();
      const pickedUpAt = Date.now();
      expect(isReconnecting()).toBe(true);
      expect(state().calls[0]).toMatchObject({ isActive: true, activeSince: pickedUpAt });
      await advance(2_000);
      offer.resolve('v=0 answer');
      await advance(0);
      last().change('connected');
      await advance(120_000);
      expect(state().calls[0]).toMatchObject({ isActive: true, activeSince: pickedUpAt });
      expect(activations()).toBe(1);
      expect(terminates()).toBe(0);
      expect(notices()).toEqual([]);
    });

    it.each(pickups)('is active once it first has audio: told by %s', async (_, pickUp) => {
      holdOffer();
      await place({ hasAudio: false });
      await advance(5_000);
      const offer = holdOffer();
      network(CELLULAR);
      await advance(100);
      await pickUp();
      await advance(2_000);
      expect(state().calls[0].isActive).toBe(false);
      offer.resolve('v=0 answer');
      await advance(1_000);
      last().change('connected');
      const connectedAt = Date.now();
      await advance(0);
      expect(state().calls[0]).toMatchObject({ isActive: true, activeSince: connectedAt });
      await advance(120_000);
      expect(state().calls[0]).toMatchObject({ isActive: true, activeSince: connectedAt });
      expect(activations()).toBe(1);
      expect(terminates()).toBe(0);
      expect(notices()).toEqual([]);
    });

    it('stays muted, and asks for no route before the audio is back', async () => {
      await place();
      run(setMuted(true));
      await callEngine.setMuted(true);
      run(setSpeakerOn(true));
      await advance(0);
      const offer = holdOffer();
      network(CELLULAR);
      // The phone leaves the speaker, which reaches the store after the pickup.
      const routes = callEngine.routeRequests();
      accepted();
      await advance(100);
      expect(callEngine.routeRequests()).toBe(routes);
      run(setSpeakerOn(false));
      await advance(200);
      expect(track.enabled).toBe(false);
      offer.resolve('v=0 answer');
      await advance(0);
      last().change('connected');
      await advance(0);
      expect(track.enabled).toBe(false);
      expect(callEngine.routeRequests()).toBe(routes + 1);
      expect(callEngine.requestedRoute()?.route).toBe('speaker');
    });

    it('stays on hold', async () => {
      await place();
      await run(callActions.setHold(true));
      network(CELLULAR);
      await advance(100);
      accepted();
      expect(track.enabled).toBe(false);
      last().change('connected');
      await advance(1_000);
      expect(isReconnecting()).toBe(false);
      expect(state()).toMatchObject({ isOnHold: true });
      expect(state().calls[0].isActive).toBe(true);
      expect(track.enabled).toBe(false);
    });

    it('still ends 20 seconds after the loss, and not later', async () => {
      holdOffer();
      await place({ hasAudio: false });
      network(OFFLINE);
      await advance(10_000);
      accepted();
      await advance(9_999);
      expect(terminates()).toBe(0);
      await advance(1);
      expectReleased();
      await advance(60_000);
      expect(terminates()).toBe(1);
      expect(notices()).toEqual([CONNECTION_LOST]);
    });
  });

  describe('whose network changes with the first offer open', () => {
    const httpError = (status: number) => ({ response: { status } });

    it('sends another offer, and ignores the first answer', async () => {
      const first = holdOffer();
      await place({ hasAudio: false });
      const second = holdOffer();
      network(CELLULAR);
      await advance(100);
      expect(offers()).toBe(2);
      const [before, after] = service.rtcOffer.mock.calls;
      expect(after[2]).not.toBe(before[2]);
      expect(after[6]).toEqual(expect.any(String));
      expect(after[6]).not.toBe(before[6]);
      // The first one is not repeated either.
      expect(before[5]!()).toBe(false);
      expect(after[5]!()).toBe(true);

      first.resolve('v=0 late answer');
      await advance(0);
      expect(connections[1].setRemoteDescription).not.toHaveBeenCalled();
      await checkOutboundPickup(store);
      expect(polls()).toBe(0);

      second.resolve('v=0 answer');
      await advance(0);
      expect(connections[1].setRemoteDescription).toHaveBeenCalledTimes(1);
      last().change('connected');
      await advance(0);
      expect(polls()).toBe(1);
      // Beyond the limit that the first offer had.
      await advance(30_000);
      expect(state().calls).toHaveLength(1);
      expect(offers()).toBe(2);
      expect(terminates()).toBe(0);
    });

    it.each([
      ['409', httpError(409)],
      ['500', httpError(500)],
      ['no response', new Error('timeout')],
    ])('ignores its late failure: %s', async (_, error) => {
      const first = holdOffer();
      await place({ hasAudio: false });
      network(CELLULAR);
      await advance(100);
      first.reject(error);
      await advance(0);
      last().change('connected');
      await advance(30_000);
      expect(state().calls).toHaveLength(1);
      expect(terminates()).toBe(0);
      expect(notices()).toEqual([]);
    });

    it.each([
      ['an answer', ({ resolve }: ReturnType<typeof holdOffer>) => resolve('v=0 late answer')],
      ['a 409', ({ reject }: ReturnType<typeof holdOffer>) => reject(httpError(409))],
      ['a 500', ({ reject }: ReturnType<typeof holdOffer>) => reject(httpError(500))],
    ])('ignores %s that comes before the connection is replaced', async (_, settle) => {
      const first = holdOffer();
      await place({ hasAudio: false });
      network(OFFLINE);
      settle(first);
      await advance(5_000);
      expect(connections[0].setRemoteDescription).not.toHaveBeenCalled();
      network(CELLULAR);
      await advance(100);
      last().change('connected');
      await advance(30_000);
      expect(state().calls).toHaveLength(1);
      expect(offers()).toBe(2);
      expect(terminates()).toBe(0);
      expect(notices()).toEqual([]);
    });

    it('does not apply an answer from the socket to the new connection', async () => {
      holdOffer();
      await place({ hasAudio: false });
      holdOffer();
      network(CELLULAR);
      await advance(100);
      const event = { call_id: sid, account_id: 3, conversation_id: 42, sdp: 'v=0 old answer' };
      arqosCallHandlers.answer(store, event);
      expect(connections[1].setRemoteDescription).not.toHaveBeenCalled();
    });

    it('ignores that its answer could not be applied', async () => {
      const first = holdOffer();
      await place({ hasAudio: false });
      const applying = deferred<void>();
      last().setRemoteDescription.mockReturnValueOnce(applying.promise);
      first.resolve('v=0 answer');
      await advance(0);
      expect(connections[0].setRemoteDescription).toHaveBeenCalledTimes(1);
      network(CELLULAR);
      applying.reject(new Error('closed'));
      await advance(100);
      last().change('connected');
      await advance(30_000);
      expect(state().calls).toHaveLength(1);
      expect(terminates()).toBe(0);
      expect(notices()).toEqual([]);
    });

    it('sends no offer before the network returns when it was already gone', async () => {
      addNetworkListener.mockImplementationOnce(listener => {
        network = listener;
        listener(OFFLINE);
        return () => {};
      });
      await place({ hasAudio: false });
      await advance(5_000);
      expect(isReconnecting()).toBe(true);
      expect(offers()).toBe(0);
      network(CELLULAR);
      await advance(100);
      expect(offers()).toBe(1);
      last().change('connected');
      accepted();
      await advance(30_000);
      expect(state().calls[0].isActive).toBe(true);
      expect(terminates()).toBe(0);
    });
  });

  it('is closed, and ended once, when its state says during a reconnect that it is over', async () => {
    await place();
    holdOffer();
    network(CELLULAR);
    await advance(100);
    service.rtcStatus.mockResolvedValue('ended');
    await advance(4_000);
    expectReleased();
    await advance(60_000);
    expect(terminates()).toBe(1);
    expect(offers()).toBe(2);
    expect(notices()).toEqual([ENDED]);
  });

  it('is only closed here when the new offer gets a 409', async () => {
    await place();
    service.rtcOffer.mockRejectedValueOnce({ response: { status: 409 } });
    network(CELLULAR);
    await advance(100);
    expectReleased();
    await advance(60_000);
    expect(terminates()).toBe(0);
    expect(notices()).toEqual([ENDED]);
  });

  it('ends once, 20 seconds after the loss, while the contact still rings', async () => {
    await place();
    network(OFFLINE);
    last().change('failed');
    await advance(19_999);
    expect(state().calls).toHaveLength(1);
    await advance(1);
    expectReleased();
    await advance(60_000);
    expect(terminates()).toBe(1);
    expect(notices()).toEqual([CONNECTION_LOST]);
  });

  it('ends without a notice when the user ends it with the connection failed', async () => {
    await place();
    network(OFFLINE);
    last().change('failed');
    const request = deferred<void>();
    service.terminate.mockReturnValueOnce(request.promise);
    systemCall.end(store, state().calls[0]);
    await advance(0);
    // Without waiting for the request.
    expectReleased();
    request.resolve();
    await advance(60_000);
    expect(terminates()).toBe(1);
    expect(notices()).toEqual([]);
  });

  it('reconnects after the pickup with the same time and no new question', async () => {
    await place();
    await advance(5_000);
    accepted();
    const before = state().calls;
    const answeredAt = since();
    const asked = polls();
    expect(answeredAt).toBe(Date.now());
    for (const next of [CELLULAR, WIFI]) {
      /* eslint-disable no-await-in-loop */
      await advance(30_000);
      network(next);
      await advance(100);
      last().change('connected');
      await advance(0);
      /* eslint-enable no-await-in-loop */
    }
    await advance(60_000);
    expect(connections).toHaveLength(3);
    expect(offers()).toBe(3);
    expect(state().calls).toBe(before);
    expect(since()).toBe(answeredAt);
    expect(polls()).toBe(asked);
    expect(service.connect).toHaveBeenCalledTimes(1);
    expect(terminates()).toBe(0);
    expect(notices()).toEqual([]);
  });
});
