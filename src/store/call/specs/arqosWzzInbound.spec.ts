import { combineReducers, configureStore } from '@reduxjs/toolkit';

import type { AppDispatch, RootState } from '@/store';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosCallState, ArqosRtcState } from '@/services/voice/arqos/arqosCallTypes';
import { callEngine } from '@/services/voice/callEngine';
import { RelayUnavailableError } from '@/services/voice/callErrors';
import { watchNetwork, type NetworkState } from '@/services/voice/networkChanges';
import {
  actionDrainsSettled,
  cancelJoin,
  pendingJoin,
  trackJoin,
} from '@/services/voice/pendingJoins';
import {
  ensureMicrophonePermission,
  setWebrtcConnectedHandler,
  webrtcEngine,
  type ConnectionState,
  type ConnectionWatcher,
} from '@/services/voice/webrtcEngine';
import { getSubscriptionDeviceId } from '@/utils/subscriptionDeviceId';
import { showToast as toast } from '@/utils/toastUtils';

import { callActions } from '../callActions';
import { arqosCallHandlers } from '../arqosCallHandlers';
import { findClaim } from '../arqosWzzInbound';
import { stopWatchingWzzCall } from '../arqosWzzReconnect';
import callReducer, {
  addCall,
  clearActiveCall,
  clearLocalCall,
  removeCall,
  setAudioRoute,
  setMuted,
  setOnHold,
  setSpeakerOn,
} from '../callSlice';

jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
let mockUuids = 0;
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => `offer-${++mockUuids}`) }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/services/voice/systemCall', () => ({
  systemCall: { endedBySid: jest.fn() },
  systemEndReason: jest.fn(),
}));
jest.mock('@/utils/subscriptionDeviceId', () => ({
  getSubscriptionDeviceId: jest.fn(async () => 'app:this-phone'),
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
jest.mock('@/services/voice/networkChanges', () => ({ watchNetwork: jest.fn() }));
jest.mock('@/services/voice/webrtcEngine', () => ({
  setWebrtcConnectedHandler: jest.fn(),
  ensureMicrophonePermission: jest.fn(),
  webrtcEngine: {
    createAnswer: jest.fn(),
    createOffer: jest.fn(),
    applyAnswer: jest.fn(),
    replaceConnection: jest.fn(),
    watchConnection: jest.fn(),
    hangup: jest.fn(),
    setMuted: jest.fn(async () => {}),
    setSpeaker: jest.fn(async () => {}),
    setHold: jest.fn(async () => {}),
    hasConnectionFailed: jest.fn(),
  },
}));

const SID = 'wzz.1';
const SERVERS = [{ urls: 'turn:turn.test', username: 'u', credential: 'c' }];
const GONE = 'CONVERSATION.CALLS.ARQOS.GONE';
const CONNECT_FAILED = 'CONVERSATION.CALLS.ARQOS.CONNECT_FAILED';
const ENDED = 'CONVERSATION.CALLS.ARQOS.ENDED';
const CONNECTION_LOST = 'CONVERSATION.CALLS.ARQOS.CONNECTION_LOST';
const NOT_ALLOWED = 'ERRORS.NOT_ALLOWED';
const MINE: ArqosCallState = {
  call_sid: SID,
  call_status: 'in-progress',
  call_agent_id: 1,
  call_device_id: 'app:this-phone',
};

const service = ArqosCallService as jest.Mocked<typeof ArqosCallService>;
const engine = webrtcEngine as jest.Mocked<typeof webrtcEngine>;
const readDeviceId = getSubscriptionDeviceId as jest.Mock;
const askMicrophone = ensureMicrophonePermission as jest.Mock;
const showToast = toast as jest.MockedFunction<typeof toast>;

let steps: string[] = [];
let connect: () => void = () => {};
// What the engine tells of the connection when the watch starts, and later.
let connection: ConnectionState = 'new';
let report: ConnectionWatcher = () => {};
let network: (now: NetworkState, before: NetworkState | null) => void = () => {};
const WIFI = { type: 'wifi', isOnline: true };
const CELLULAR = { type: 'cellular', isOnline: true };
const OFFLINE = { type: 'none', isOnline: false };

const deferred = <T = void>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
};
const flush = () => new Promise(resolve => setImmediate(resolve));
const wait = async (ms: number) => {
  jest.advanceTimersByTime(ms);
  await flush();
};
const httpError = (status: number, data?: unknown) => ({ response: { status, data } });
const REFUSED = httpError(401, { error: 'You are not authorized to do this action' });
const NO_SESSION = httpError(401, { errors: ['Sign in first'] });
const noResponse = Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
const micDenied = () => Object.assign(new Error('denied'), { name: 'MicrophoneDeniedError' });

const build = (turnMs = 15_000) => {
  const ringExpiresAt = Date.now() + turnMs;
  const store = configureStore({
    reducer: combineReducers({
      calls: callReducer,
      auth: (
        state: { user: object | null } = { user: { id: 1, account_id: 1, accounts: [] } },
        action: { type: string },
      ) => (action.type === 'test/logout' ? { user: null } : state),
    }),
  });
  store.dispatch(
    addCall({
      callSid: SID,
      backend: 'arqos',
      provider: 'whatsapp',
      media: 'wzz',
      callDirection: 'inbound',
      inboxId: 7,
      accountId: 3,
      conversationDisplayId: 42,
      ringExpiresAt,
    }),
  );
  const run = store.dispatch as unknown as AppDispatch;
  const getState = store.getState as unknown as () => RootState;
  const calls = () => store.getState().calls;
  const answer = () => trackJoin(SID, run(callActions.joinCall(SID)).unwrap());
  return { store, run, getState, calls, answer, ringExpiresAt };
};
type Test = ReturnType<typeof build>;

/** Answers and lets the 3 s without a connection pass. */
const answerSlowly = async (test: Test) => {
  const joining = test.answer();
  joining.catch(() => {});
  await flush();
  await wait(3_000);
  return joining;
};

// What upstream does when the user ends a call that is being answered.
const giveUp = ({ run }: Test) => {
  const pending = pendingJoin(SID);
  cancelJoin(SID);
  callEngine.hangup('whatsapp').catch(() => {});
  return pending?.then(result =>
    result.status === 'joined'
      ? run(callActions.endCall()).unwrap()
      : run(callActions.rejectIncomingCall(SID)).unwrap(),
  );
};

const handlerStore = (test: Test) =>
  test.store as unknown as Parameters<typeof arqosCallHandlers.terminated>[0];
const TERMINATED = { call_id: SID, conversation_id: 42, account_id: 3, status: 'completed' };
// As the realtime connector does.
const terminated = (test: Test) =>
  arqosCallHandlers.terminated(handlerStore(test), TERMINATED, callSid => {
    const release = () => {
      callEngine.hangup('whatsapp').catch(() => {});
      test.store.dispatch(clearActiveCall());
      test.store.dispatch(clearLocalCall(callSid));
    };
    const pending = pendingJoin(callSid);
    cancelJoin(callSid);
    if (pending) pending.then(release, release);
    else release();
  });

const requests = () => ({
  pass: service.pass.mock.calls.length,
  terminate: service.terminate.mock.calls.length,
});
const NONE = { pass: 0, terminate: 0 };
const PASS = { pass: 1, terminate: 0 };
const TERMINATE = { pass: 0, terminate: 1 };
const notices = () => showToast.mock.calls.map(([{ message }]) => message);

const expectClean = ({ calls }: Test) => {
  expect(calls().calls).toEqual([]);
  expect(calls().isJoining).toBe(false);
  expect(calls().localCallSid).toBeNull();
  expect(engine.hangup).toHaveBeenCalled();
};
const expectActive = ({ calls }: Test) => {
  expect(calls().calls[0].isActive).toBe(true);
  expect(calls().localCallSid).toBe(SID);
  expect(calls().isJoining).toBe(false);
};

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate'] });
  jest.clearAllMocks();
  steps = [];
  connect = () => {};
  const step =
    <T>(name: string, value: T) =>
    async () => {
      steps.push(name);
      return value;
    };
  service.rtcConfig
    .mockReset()
    .mockImplementation(step('rtcConfig', { enabled: true as const, iceServers: SERVERS }));
  service.rtcOffer.mockReset().mockImplementation(step('rtcOffer', 'answer a=setup:actpass'));
  service.acceptRtc.mockReset().mockImplementation(step('acceptRtc', 'active' as const));
  service.pass.mockReset().mockImplementation(step('pass', undefined));
  service.terminate.mockReset().mockImplementation(step('terminate', undefined));
  service.callState.mockReset().mockResolvedValue({});
  readDeviceId.mockReset().mockResolvedValue('app:this-phone');
  askMicrophone.mockReset().mockImplementation(step('microphone', undefined));
  engine.createOffer.mockReset().mockImplementation(step('createOffer', 'v=0 offer'));
  engine.applyAnswer.mockReset().mockImplementation(step('applyAnswer', undefined));
  engine.replaceConnection
    .mockReset()
    .mockImplementation(step('replaceConnection', 'v=0 replacement'));
  connection = 'new';
  report = () => {};
  engine.watchConnection.mockReset().mockImplementation(watcher => {
    report = watcher;
    watcher(connection);
  });
  engine.hangup.mockReset().mockImplementation(async () => {
    const released = report;
    report = () => {};
    released('released');
  });
  (watchNetwork as jest.Mock).mockReset().mockImplementation(listener => {
    network = listener;
    listener(WIFI, null);
    return () => {};
  });
  engine.hasConnectionFailed.mockReset().mockReturnValue(false);
  (setWebrtcConnectedHandler as jest.Mock).mockImplementation((handler: (() => void) | null) => {
    connect = handler ?? (() => {});
  });
});

afterEach(() => {
  stopWatchingWzzCall();
  jest.useRealTimers();
  expect(service.preAccept).not.toHaveBeenCalled();
  expect(service.accept).not.toHaveBeenCalled();
  expect(engine.createAnswer).not.toHaveBeenCalled();
});

describe('answering', () => {
  it('offers, applies the answer and then accepts', async () => {
    const test = build();
    await expect(answerSlowly(test)).resolves.toEqual({ status: 'joined' });
    expect(steps).toEqual([
      'rtcConfig',
      'microphone',
      'createOffer',
      'rtcOffer',
      'applyAnswer',
      'acceptRtc',
    ]);
    expect(service.rtcConfig).toHaveBeenCalledWith(7, 3);
    expect(engine.createOffer).toHaveBeenCalledWith(SERVERS, { requireRelay: true });
    expect(service.rtcOffer).toHaveBeenCalledWith(
      7,
      SID,
      'v=0 offer',
      3,
      test.ringExpiresAt,
      expect.any(Function),
      expect.stringMatching(/^offer-/),
    );
    expect(engine.applyAnswer).toHaveBeenCalledWith('answer a=setup:active');
    expect(service.acceptRtc).toHaveBeenCalledWith(7, SID, 3);
    expectActive(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });

  it('uses the converter of the secondary line, also to reconnect', async () => {
    const test = build();
    test.store.dispatch(addCall({ callSid: SID, callDirection: 'inbound', line: 'secondary' }));
    await expect(answerSlowly(test)).resolves.toEqual({ status: 'joined' });
    expect(service.rtcConfig.mock.calls).toEqual([[7, 3, 'secondary']]);
    network(CELLULAR, WIFI);
    await flush();
    expect(engine.replaceConnection).toHaveBeenCalledTimes(1);
    expect(service.rtcConfig.mock.calls).toEqual([
      [7, 3, 'secondary'],
      [7, 3, 'secondary'],
    ]);
  });

  it('accepts as soon as the audio connects, and only once', async () => {
    const test = build();
    const joining = test.answer();
    await flush();
    await wait(1_000);
    expect(service.acceptRtc).not.toHaveBeenCalled();
    connect();
    await flush();
    expect(service.acceptRtc).toHaveBeenCalledTimes(1);
    await joining;
    await wait(60_000);
    expect(service.acceptRtc).toHaveBeenCalledTimes(1);
    expectActive(test);
  });

  it('accepts 3 seconds after the answer without a connection, and only once', async () => {
    const test = build();
    const joining = test.answer();
    await flush();
    await wait(2_999);
    expect(service.acceptRtc).not.toHaveBeenCalled();
    await wait(1);
    expect(service.acceptRtc).toHaveBeenCalledTimes(1);
    await joining;
    connect();
    await wait(60_000);
    expect(service.acceptRtc).toHaveBeenCalledTimes(1);
    expectActive(test);
  });

  it('accepts 1 second before the end of the turn, if that comes first', async () => {
    const test = build(5_000);
    service.rtcOffer.mockImplementationOnce(async () => {
      jest.setSystemTime(test.ringExpiresAt - 2_500);
      return 'answer';
    });
    const joining = test.answer();
    await flush();
    await wait(1_499);
    expect(service.acceptRtc).not.toHaveBeenCalled();
    await wait(1);
    expect(service.acceptRtc).toHaveBeenCalledTimes(1);
    await expect(joining).resolves.toEqual({ status: 'joined' });
  });

  it('accepts at once when less than that is left after the answer', async () => {
    const test = build(5_000);
    service.rtcOffer.mockImplementationOnce(async () => {
      jest.setSystemTime(test.ringExpiresAt - 500);
      return 'answer';
    });
    const joining = test.answer();
    await flush();
    await wait(0);
    expect(service.acceptRtc).toHaveBeenCalledTimes(1);
    await joining;
  });

  it('does not accept before the answer is applied, even if the audio connects early', async () => {
    const applied = deferred();
    engine.applyAnswer.mockReturnValueOnce(applied.promise);
    const joining = build().answer();
    await flush();
    connect();
    await wait(5_000);
    expect(service.acceptRtc).not.toHaveBeenCalled();
    applied.resolve();
    await expect(joining).resolves.toEqual({ status: 'joined' });
    expect(service.acceptRtc).toHaveBeenCalledTimes(1);
  });

  it('is not active before the server accepts', async () => {
    const accept = deferred<ArqosRtcState>();
    service.acceptRtc.mockReturnValueOnce(accept.promise);
    const test = build();
    const joining = answerSlowly(test);
    await flush();
    await flush();
    expect(service.acceptRtc).toHaveBeenCalledTimes(1);
    expect(test.calls().calls[0].isActive).toBe(false);
    expect(test.calls().joiningCallSid).toBe(SID);
    accept.resolve('active');
    await joining;
    expectActive(test);
  });

  it('keeps the audio choices made while answering', async () => {
    const test = build();
    const joining = test.answer();
    await flush();
    test.store.dispatch(setMuted(true));
    connect();
    await joining;
    expect(engine.setMuted).toHaveBeenLastCalledWith(true);
  });

  it('accepts first, and then makes an offer, once 4 seconds are left without one', async () => {
    engine.createOffer.mockReturnValueOnce(new Promise(() => {}));
    const test = build(10_000);
    const joining = test.answer();
    await flush();
    await wait(5_999);
    expect(service.acceptRtc).not.toHaveBeenCalled();
    await wait(1);
    await expect(joining).resolves.toEqual({ status: 'joined' });
    await flush();
    expect(service.acceptRtc).toHaveBeenCalledTimes(1);
    expect(engine.createOffer).toHaveBeenCalledTimes(2);
    expect(service.rtcOffer.mock.calls.at(-1)![4]).toBe(Date.now() + 20_000);
    expect(engine.applyAnswer).toHaveBeenCalledTimes(1);
    connect();
    await wait(60_000);
    expectActive(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });

  // Whether or not the server knew the offer when it took the accept.
  it.each<ArqosRtcState>(['active', 'none'])(
    'accepts first once 4 seconds are left, and repeats the offer it had sent (%s)',
    async rtc => {
      service.rtcOffer.mockReturnValueOnce(new Promise(() => {}));
      service.acceptRtc.mockResolvedValueOnce(rtc);
      const test = build(10_000);
      const joining = test.answer();
      await flush();
      await wait(5_999);
      expect(service.acceptRtc).not.toHaveBeenCalled();
      await wait(1);
      await expect(joining).resolves.toEqual({ status: 'joined' });
      await flush();
      expect(service.acceptRtc).toHaveBeenCalledTimes(1);
      // The same connection, SDP and offer id.
      expect(engine.createOffer).toHaveBeenCalledTimes(1);
      expect(engine.hangup).not.toHaveBeenCalled();
      const [first, second] = service.rtcOffer.mock.calls;
      expect(service.rtcOffer).toHaveBeenCalledTimes(2);
      expect(second[2]).toBe(first[2]);
      expect(second[6]).toBe(first[6]);
      expect(second[6]).toMatch(/^offer-/);
      expect(second[4]).toBe(Date.now() + 20_000);
      expect(engine.applyAnswer).toHaveBeenCalledTimes(1);
      connect();
      await wait(60_000);
      expectActive(test);
      expect(requests()).toEqual(NONE);
      expect(notices()).toEqual([]);
    },
  );

  const lateWhileApplying = async (rtc: ArqosRtcState) => {
    const applied = deferred();
    engine.applyAnswer.mockReturnValueOnce(applied.promise);
    service.acceptRtc.mockResolvedValueOnce(rtc);
    const test = build(10_000);
    const joining = test.answer();
    await flush();
    await wait(6_000);
    await expect(joining).resolves.toEqual({ status: 'joined' });
    await flush();
    return { test, applied };
  };

  it('does not repeat an offer whose answer is being applied', async () => {
    const { test, applied } = await lateWhileApplying('active');
    applied.resolve();
    await flush();
    expect(service.rtcOffer).toHaveBeenCalledTimes(1);
    expect(engine.applyAnswer).toHaveBeenCalledTimes(1);
    connect();
    await wait(60_000);
    expectActive(test);
    expect(requests()).toEqual(NONE);
  });

  it('ends the call when that answer cannot be applied', async () => {
    const { test, applied } = await lateWhileApplying('active');
    applied.reject(new Error('bad sdp'));
    await flush();
    expectClean(test);
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([CONNECT_FAILED]);
  });

  it('makes a new offer when the converter lost the connection being answered', async () => {
    const { test } = await lateWhileApplying('none');
    expect(engine.hangup).toHaveBeenCalled();
    expect(engine.createOffer).toHaveBeenCalledTimes(2);
    const [first, second] = service.rtcOffer.mock.calls;
    expect(second[6]).not.toBe(first[6]);
    connect();
    await wait(60_000);
    expectActive(test);
  });

  it.each<[string, unknown, object, string]>([
    ['409', httpError(409), NONE, GONE],
    ['500', httpError(500), TERMINATE, CONNECT_FAILED],
  ])('closes a call whose repeated offer gets a %s', async (_, error, sent, notice) => {
    service.rtcOffer.mockReturnValueOnce(new Promise(() => {})).mockRejectedValueOnce(error);
    const test = build(10_000);
    const joining = test.answer();
    await flush();
    await wait(6_000);
    await expect(joining).resolves.toEqual({ status: 'joined' });
    await flush();
    expectClean(test);
    expect(requests()).toEqual(sent);
    expect(notices()).toEqual([notice]);
  });

  it.each([
    ['succeeds', (offer: ReturnType<typeof deferred<string>>) => offer.resolve('late')],
    ['fails', (offer: ReturnType<typeof deferred<string>>) => offer.reject(noResponse)],
  ])('ignores the first request of a repeated offer when it %s later', async (_, settle) => {
    const old = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(old.promise);
    const test = build(10_000);
    const joining = test.answer();
    await flush();
    const canRetry = service.rtcOffer.mock.calls[0][5]!;
    await wait(6_000);
    expect(canRetry()).toBe(false);
    settle(old);
    await joining;
    await flush();
    expect(engine.applyAnswer.mock.calls).toEqual([['answer a=setup:active']]);
    connect();
    await wait(60_000);
    expectActive(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });

  it('repeats the offer only during the turn and while the user wants the call', async () => {
    const offer = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(offer.promise);
    const test = build();
    const joining = test.answer();
    await flush();
    const canRetry = service.rtcOffer.mock.calls[0][5]!;
    expect(canRetry()).toBe(true);
    jest.setSystemTime(test.ringExpiresAt);
    expect(canRetry()).toBe(false);
    jest.setSystemTime(test.ringExpiresAt - 5_000);
    expect(canRetry()).toBe(true);
    cancelJoin(SID);
    expect(canRetry()).toBe(false);
    offer.reject(noResponse);
    await joining;
  });
});

describe('failures before the claim', () => {
  it('hands a denied microphone to the caller', async () => {
    engine.createOffer.mockRejectedValueOnce(micDenied());
    const test = build();
    await expect(test.answer()).rejects.toMatchObject({ name: 'MicrophoneDeniedError' });
    expect(test.calls().isJoining).toBe(false);
    expect(test.calls().localCallSid).toBeNull();
    expect(engine.hangup).toHaveBeenCalled();
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });

  it.each<[string, () => void]>([
    ['rtc_config fails', () => service.rtcConfig.mockRejectedValueOnce(httpError(500))],
    // Not the same as a call that is gone.
    ['rtc_config gets a 404', () => service.rtcConfig.mockRejectedValueOnce(httpError(404))],
    ['the converter is off', () => service.rtcConfig.mockResolvedValueOnce({ enabled: false })],
    ['the offer fails', () => engine.createOffer.mockRejectedValueOnce(new Error('no relay'))],
    ['the answer is refused', () => engine.applyAnswer.mockRejectedValueOnce(new Error('sdp'))],
    ['the connection fails', () => engine.hasConnectionFailed.mockReturnValue(true)],
    ['rtc_offer gets a 422', () => service.rtcOffer.mockRejectedValueOnce(httpError(422))],
    ['rtc_offer gets a 500', () => service.rtcOffer.mockRejectedValueOnce(httpError(500))],
    ['rtc_offer stays unsettled', () => service.rtcOffer.mockRejectedValueOnce(noResponse)],
    ['rtc_offer gets a 524', () => service.rtcOffer.mockRejectedValueOnce(httpError(524))],
  ])('passes the call on when %s', async (_, arrange) => {
    arrange();
    const test = build();
    await expect(answerSlowly(test)).resolves.toEqual({ status: 'already_ended' });
    expect(test.calls()).toMatchObject({ calls: [], isJoining: false, localCallSid: null });
    // Without an offer there is no audio to release.
    expect(engine.hangup).toHaveBeenCalledTimes(engine.createOffer.mock.calls.length);
    expect(service.acceptRtc).not.toHaveBeenCalled();
    expect(service.pass).toHaveBeenCalledWith(7, SID, 3);
    expect(requests()).toEqual(PASS);
    expect(notices()).toEqual([CONNECT_FAILED]);
  });
});

it.each([15_000, 3_000])('sends only the pass without a device id (%i ms left)', async turnMs => {
  readDeviceId.mockRejectedValue(new Error('no id'));
  const test = build(turnMs);
  await expect(test.answer()).resolves.toEqual({ status: 'already_ended' });
  expect(test.calls()).toMatchObject({ calls: [], isJoining: false, localCallSid: null });
  expect(steps).toEqual(['pass']);
  expect(notices()).toEqual([CONNECT_FAILED]);
});

describe.each(['rtcOffer', 'acceptRtc'] as const)('%s refused', request => {
  it.each([
    ['404', httpError(404), GONE, 'answered_elsewhere'],
    ['409', httpError(409), GONE, 'answered_elsewhere'],
    ['no permission', REFUSED, NOT_ALLOWED, 'already_ended'],
    ['no session', NO_SESSION, undefined, 'already_ended'],
  ])('closes without a request: %s', async (_, error, notice, status) => {
    service[request].mockReset().mockRejectedValueOnce(error);
    const test = build();
    await expect(answerSlowly(test)).resolves.toEqual({ status });
    expectClean(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual(notice ? [notice] : []);
  });
});

describe('failures of accept', () => {
  it('ends the call after a 422', async () => {
    service.acceptRtc.mockRejectedValueOnce(httpError(422));
    const test = build();
    await expect(answerSlowly(test)).resolves.toEqual({ status: 'already_ended' });
    expectClean(test);
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([CONNECT_FAILED]);
    expect(service.callState).not.toHaveBeenCalled();
  });

  it.each([
    ['no response', noResponse],
    ['502', httpError(502)],
    ['524', httpError(524)],
    ['500', httpError(500)],
  ])('goes on when the server gave the call to this device (%s)', async (_, error) => {
    service.acceptRtc.mockRejectedValueOnce(error);
    service.callState.mockResolvedValue(MINE);
    const test = build();
    await expect(answerSlowly(test)).resolves.toEqual({ status: 'joined' });
    expect(service.callState).toHaveBeenCalledWith(42, 3);
    expectActive(test);
    expect(service.rtcOffer).toHaveBeenCalledTimes(1);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
    // Its audio still has a limit.
    await wait(20_000);
    expectClean(test);
    expect(requests()).toEqual(TERMINATE);
  });

  // The server stopped before it recorded the device.
  it('ends the call after a 500 when it is this user’s, with no device named', async () => {
    service.acceptRtc.mockRejectedValueOnce(httpError(500));
    const { call_device_id: _device, ...unnamed } = MINE;
    service.callState.mockResolvedValue(unnamed);
    const test = build();
    await expect(answerSlowly(test)).resolves.toEqual({ status: 'already_ended' });
    expectClean(test);
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([CONNECT_FAILED]);
  });

  it.each([null, 'app:other'])('sends nothing after a 500 when device %s has it', async device => {
    service.acceptRtc.mockRejectedValueOnce(httpError(500));
    service.callState.mockResolvedValue({ ...MINE, call_device_id: device });
    const test = build();
    await expect(answerSlowly(test)).resolves.toEqual({ status: 'answered_elsewhere' });
    expectClean(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([GONE]);
  });

  it.each([
    ['no response', noResponse],
    ['500', httpError(500)],
  ])('passes the call on when it still rings here after the lookups (%s)', async (_, error) => {
    service.acceptRtc.mockRejectedValueOnce(error);
    service.callState.mockResolvedValue({ ...MINE, call_status: 'ringing' });
    const test = build();
    const joining = answerSlowly(test);
    await flush();
    await flush();
    await wait(3_000);
    expect(requests()).toEqual(NONE);
    await wait(3_000);
    await expect(joining).resolves.toEqual({ status: 'already_ended' });
    expectClean(test);
    expect(requests()).toEqual(PASS);
    expect(notices()).toEqual([CONNECT_FAILED]);
  });

  it.each<[string, () => void, string, string]>([
    [
      'answered by another agent',
      () => service.callState.mockResolvedValue({ ...MINE, call_agent_id: 2 }),
      GONE,
      'answered_elsewhere',
    ],
    [
      'answered by this user on another device',
      () => service.callState.mockResolvedValue({ ...MINE, call_device_id: 'app:other' }),
      GONE,
      'answered_elsewhere',
    ],
    [
      'answered by this user on the web panel',
      () => service.callState.mockResolvedValue({ ...MINE, call_device_id: null }),
      GONE,
      'answered_elsewhere',
    ],
    [
      'answered by this user, on a device the server does not name',
      () => service.callState.mockResolvedValue({ ...MINE, call_device_id: undefined }),
      GONE,
      'answered_elsewhere',
    ],
    [
      'unknown',
      () => service.callState.mockRejectedValue(noResponse),
      CONNECT_FAILED,
      'already_ended',
    ],
  ])('closes without a request when the call is %s', async (_, arrange, notice, status) => {
    service.acceptRtc.mockRejectedValueOnce(noResponse);
    arrange();
    const test = build();
    const joining = answerSlowly(test);
    await flush();
    await flush();
    await wait(3_000);
    await wait(3_000);
    await expect(joining).resolves.toEqual({ status });
    expectClean(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([notice]);
  });

  it('reconnects a claimed call whose connection had already failed', async () => {
    const accept = deferred<ArqosRtcState>();
    service.acceptRtc.mockReturnValueOnce(accept.promise);
    const test = build();
    const joining = answerSlowly(test);
    await flush();
    await flush();
    engine.hasConnectionFailed.mockReturnValue(true);
    connection = 'failed';
    accept.resolve('active');
    await expect(joining).resolves.toEqual({ status: 'joined' });
    await flush();
    expect(engine.replaceConnection).toHaveBeenCalledTimes(1);
    const [first, second] = service.rtcOffer.mock.calls;
    expect(second[2]).toBe('v=0 replacement');
    expect(second[6]).not.toBe(first[6]);
    report('connected');
    await wait(60_000);
    expectActive(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });
});

it('restores the speaker of a call whose connection had failed when accept returned', async () => {
  const accept = deferred<ArqosRtcState>();
  service.acceptRtc.mockReturnValueOnce(accept.promise);
  const test = build();
  const available = ['earpiece' as const, 'speaker' as const];
  const joining = answerSlowly(test);
  await flush();
  await flush();
  test.store.dispatch(setAudioRoute({ current: 'speaker', available }));
  test.store.dispatch(setMuted(true));
  test.store.dispatch(setOnHold(true));
  engine.hasConnectionFailed.mockReturnValue(true);
  connection = 'failed';
  accept.resolve('active');
  await joining;
  expect(engine.setMuted).toHaveBeenLastCalledWith(true);
  expect(engine.setHold).toHaveBeenLastCalledWith(true);
  await flush();
  expect(engine.replaceConnection).toHaveBeenCalledTimes(1);
  // The phone leaves the speaker a while after the old connection closes.
  await wait(300);
  test.store.dispatch(setAudioRoute({ current: 'earpiece', available }));
  await wait(300);
  // Asked for here, it would count as a choice of the user during the reconnect.
  expect(engine.setSpeaker).not.toHaveBeenCalled();
  report('connected');
  await flush();
  expect(engine.setSpeaker.mock.calls).toEqual([[true]]);
  expectActive(test);
});

describe('giving up', () => {
  it.each<[string, (gate: Promise<never>) => void]>([
    ['rtc_config', gate => service.rtcConfig.mockReturnValueOnce(gate)],
    ['the offer', gate => engine.createOffer.mockReturnValueOnce(gate)],
    ['rtc_offer', gate => service.rtcOffer.mockReturnValueOnce(gate)],
    ['the answer', gate => engine.applyAnswer.mockReturnValueOnce(gate)],
  ])('during %s leaves the pass to upstream, once', async (_, arrange) => {
    const gate = deferred<never>();
    arrange(gate.promise);
    const test = build();
    const joining = test.answer();
    await flush();
    const ending = giveUp(test);
    gate.reject(new Error('Superseded by a newer call'));
    await expect(joining).resolves.toEqual({ status: 'already_ended' });
    await ending;
    expectClean(test);
    expect(service.acceptRtc).not.toHaveBeenCalled();
    expect(requests()).toEqual(PASS);
    expect(notices()).toEqual([]);
  });

  it('while waiting for the connection does not wait for its end, nor accepts', async () => {
    const test = build();
    const joining = test.answer();
    await flush();
    await wait(500);
    const ending = giveUp(test);
    await wait(500);
    await expect(joining).resolves.toEqual({ status: 'already_ended' });
    await ending;
    await wait(10_000);
    expectClean(test);
    expect(service.acceptRtc).not.toHaveBeenCalled();
    expect(requests()).toEqual(PASS);
  });

  const duringAccept = async (
    settle: (accept: ReturnType<typeof deferred<ArqosRtcState>>) => void,
    status = 'already_ended',
  ) => {
    const accept = deferred<ArqosRtcState>();
    service.acceptRtc.mockReturnValueOnce(accept.promise);
    const test = build();
    const joining = answerSlowly(test);
    await flush();
    await flush();
    expect(service.acceptRtc).toHaveBeenCalledTimes(1);
    const ending = giveUp(test);
    settle(accept);
    await expect(joining).resolves.toEqual({ status });
    await ending;
    await flush();
    expectClean(test);
    expect(notices()).toEqual([]);
  };

  it.each<ArqosRtcState>(['active', 'none'])('ends a call accepted meanwhile (%s)', async rtc => {
    await duringAccept(accept => accept.resolve(rtc));
    expect(requests()).toEqual(TERMINATE);
    expect(service.rtcOffer).toHaveBeenCalledTimes(1);
  });

  it.each([
    [422, TERMINATE],
    [409, NONE],
  ])('sends one request at most when accept gets a %i', async (status, sent) => {
    await duringAccept(
      accept => accept.reject(httpError(status)),
      status === 409 ? 'answered_elsewhere' : undefined,
    );
    expect(requests()).toEqual(sent);
  });

  it.each<[string, unknown, ArqosCallState]>([
    ['no response', noResponse, MINE],
    ['500', httpError(500), MINE],
    ['500, no device named', httpError(500), { ...MINE, call_device_id: undefined }],
  ])('ends an accept that turns out to be this device’s (%s)', async (_, error, state) => {
    service.callState.mockResolvedValue(state);
    await duringAccept(accept => accept.reject(error));
    expect(requests()).toEqual(TERMINATE);
  });

  it.each([
    ['no response', noResponse],
    ['500', httpError(500)],
  ])('passes on, once, a call that still rings here (%s)', async (_, error) => {
    service.callState.mockResolvedValue({ ...MINE, call_status: 'ringing' });
    await duringAccept(accept => accept.reject(error));
    await wait(3_000);
    await wait(3_000);
    expect(requests()).toEqual(PASS);
  });

  it('leaves alone the call that the same user answered on the web panel', async () => {
    service.callState.mockResolvedValue({ ...MINE, call_device_id: undefined });
    await duringAccept(accept => accept.reject(noResponse));
    await wait(10_000);
    expect(requests()).toEqual(NONE);
  });

  it('does not wait for an open lookup, whose result still ends the call', async () => {
    const lookup = deferred<ArqosCallState>();
    service.acceptRtc.mockRejectedValueOnce(noResponse);
    service.callState.mockReturnValueOnce(lookup.promise);
    const test = build();
    const joining = answerSlowly(test);
    await flush();
    await flush();
    const ending = giveUp(test);
    await wait(500);
    await expect(joining).resolves.toEqual({ status: 'already_ended' });
    await ending;
    expectClean(test);
    expect(requests()).toEqual(NONE);
    // A logout, or Android's headless task, waits for the lookup and for its request.
    const request = deferred();
    service.terminate.mockReturnValueOnce(request.promise);
    let isSettled = false;
    actionDrainsSettled().then(() => (isSettled = true));
    lookup.resolve(MINE);
    await flush();
    expect(requests()).toEqual(TERMINATE);
    expect(isSettled).toBe(false);
    request.resolve();
    await flush();
    expect(isSettled).toBe(true);
    expect(notices()).toEqual([]);
  });
});

describe('server events while answering', () => {
  it('goes on after `withdrawn`', async () => {
    const test = build();
    const joining = test.answer();
    await flush();
    arqosCallHandlers.withdrawn(handlerStore(test), TERMINATED);
    connect();
    await expect(joining).resolves.toEqual({ status: 'joined' });
    expectActive(test);
  });

  it.each(['before', 'during', 'after'])(
    'leaves nothing after `terminated` %s accept',
    async at => {
      const accept = deferred<ArqosRtcState>();
      service.acceptRtc.mockReturnValueOnce(accept.promise);
      const test = build();
      const joining = test.answer();
      await flush();
      if (at === 'before') terminated(test);
      await wait(3_000);
      if (at === 'during') terminated(test);
      accept.resolve('active');
      await joining;
      if (at === 'after') terminated(test);
      await wait(30_000);
      expectClean(test);
      expect(service.acceptRtc).toHaveBeenCalledTimes(at === 'before' ? 0 : 1);
      expect(service.pass).not.toHaveBeenCalled();
      expect(service.terminate).toHaveBeenCalledTimes(at === 'during' ? 1 : 0);
      expect(notices()).toEqual([]);
    },
  );
});

describe('audio that never connects', () => {
  it('ends the call once, 20 seconds after the response of accept', async () => {
    const accept = deferred<ArqosRtcState>();
    service.acceptRtc.mockReturnValueOnce(accept.promise);
    const test = build();
    const joining = answerSlowly(test);
    await flush();
    await flush();
    await wait(5_000);
    accept.resolve('active');
    await joining;
    await wait(19_999);
    expectActive(test);
    await wait(1);
    expectClean(test);
    expect(notices()).toEqual([CONNECT_FAILED]);
    expect(requests()).toEqual(TERMINATE);
    await wait(60_000);
    expect(requests()).toEqual(TERMINATE);
  });

  it('leaves a call that connects after the accept', async () => {
    const test = build();
    await answerSlowly(test);
    await wait(10_000);
    connect();
    await wait(60_000);
    expectActive(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });
});

describe('watching the connection', () => {
  const watches = () => engine.watchConnection.mock.calls.length;
  const never = () => new Promise<never>(() => {});

  it('starts when accept returns, once', async () => {
    const accept = deferred<ArqosRtcState>();
    service.acceptRtc.mockReturnValueOnce(accept.promise);
    const test = build();
    const joining = answerSlowly(test);
    await flush();
    await flush();
    expect(service.acceptRtc).toHaveBeenCalledTimes(1);
    expect(watches()).toBe(0);
    accept.resolve('active');
    await joining;
    connect();
    await wait(60_000);
    expect(watches()).toBe(1);
    expectActive(test);
  });

  it('starts once when a lookup finds the claim', async () => {
    service.acceptRtc.mockRejectedValueOnce(noResponse);
    service.callState.mockResolvedValue(MINE);
    await answerSlowly(build());
    await flush();
    expect(watches()).toBe(1);
  });

  it('starts once with an offer still open after accept first', async () => {
    service.rtcOffer.mockImplementation(never);
    const joining = build(10_000).answer();
    await flush();
    await wait(6_000);
    await joining;
    await flush();
    expect(watches()).toBe(1);
  });

  it('waits for the offer when the converter has no connection', async () => {
    service.acceptRtc.mockResolvedValueOnce('none');
    const test = build();
    const joining = test.answer();
    await flush();
    const sdp = deferred<string>();
    engine.createOffer.mockReturnValueOnce(sdp.promise);
    connect();
    await joining;
    await flush();
    expect(engine.createOffer).toHaveBeenCalledTimes(2);
    expect(watches()).toBe(0);
    sdp.resolve('v=0 offer');
    await flush();
    expect(watches()).toBe(1);
    connect();
    await wait(60_000);
    expect(watches()).toBe(1);
    expectActive(test);
  });

  it.each([404, 409, 422])('never starts after a %i of accept', async status => {
    service.acceptRtc.mockRejectedValueOnce(httpError(status));
    await answerSlowly(build());
    await wait(60_000);
    expect(watches()).toBe(0);
  });

  it('never starts for a claim given up meanwhile', async () => {
    const accept = deferred<ArqosRtcState>();
    service.acceptRtc.mockReturnValueOnce(accept.promise);
    const test = build();
    const joining = answerSlowly(test);
    await flush();
    await flush();
    const ending = giveUp(test);
    accept.resolve('active');
    await joining;
    await ending;
    await wait(60_000);
    expect(watches()).toBe(0);
    expect(requests()).toEqual(TERMINATE);
  });

  it('never starts when the user ends the call during its new offer', async () => {
    service.acceptRtc.mockResolvedValueOnce('none');
    const test = build();
    const joining = test.answer();
    await flush();
    const sdp = deferred<string>();
    engine.createOffer.mockReturnValueOnce(sdp.promise);
    connect();
    await joining;
    await flush();
    await test.run(callActions.endCall()).unwrap();
    sdp.resolve('v=0 offer');
    await flush();
    expect(watches()).toBe(0);
  });
});

describe('a reconnect while the first offer is still open', () => {
  type Offer = ReturnType<typeof deferred<string>>;
  /** Claimed with accept first; `repeated` is its first offer, sent again. */
  const acceptFirst = async () => {
    const repeated = deferred<string>();
    service.rtcOffer
      .mockReturnValueOnce(new Promise(() => {}))
      .mockReturnValueOnce(repeated.promise);
    const test = build(10_000);
    const joining = test.answer();
    await flush();
    await wait(6_000);
    await joining;
    await flush();
    expect(service.rtcOffer).toHaveBeenCalledTimes(2);
    return { test, repeated };
  };
  const outcomes: [string, (offer: Offer) => void][] = [
    ['answer', offer => offer.resolve('late')],
    ['409', offer => offer.reject(httpError(409))],
    ['500', offer => offer.reject(httpError(500))],
    ['timeout', offer => offer.reject(noResponse)],
  ];

  it.each(outcomes)('ignores its late %s, and applies its own answer', async (_, settle) => {
    const { test, repeated } = await acceptFirst();
    const own = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(own.promise);
    network(CELLULAR, WIFI);
    await flush();
    expect(service.rtcOffer).toHaveBeenCalledTimes(3);
    expect(service.rtcOffer.mock.calls[1][5]!()).toBe(false);
    settle(repeated);
    await flush();
    expect(engine.applyAnswer).not.toHaveBeenCalled();
    expectActive(test);
    own.resolve('own');
    await flush();
    expect(engine.applyAnswer.mock.calls).toEqual([['own']]);
    report('connected');
    await wait(60_000);
    expectActive(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });

  // Offline, the reconnect has not replaced the connection yet.
  it.each(outcomes)('ignores its late %s while there is no network', async (_, settle) => {
    const { test, repeated } = await acceptFirst();
    network(OFFLINE, WIFI);
    expect(service.rtcOffer.mock.calls[1][5]!()).toBe(false);
    settle(repeated);
    await flush();
    expect(engine.applyAnswer).not.toHaveBeenCalled();
    expectActive(test);
    network(CELLULAR, OFFLINE);
    await flush();
    expect(engine.applyAnswer).toHaveBeenCalledTimes(1);
    report('connected');
    await wait(60_000);
    expectActive(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });

  it.each(outcomes)('ignores the late %s of the offer made after accept', async (_, settle) => {
    const old = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(old.promise);
    const test = build(3_000);
    await test.answer();
    await flush();
    network(CELLULAR, WIFI);
    await flush();
    settle(old);
    await flush();
    expect(engine.applyAnswer).toHaveBeenCalledTimes(1);
    report('connected');
    await wait(60_000);
    expectActive(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });

  it('ignores a failure to apply the answer to the connection it replaced', async () => {
    const applied = deferred();
    engine.applyAnswer.mockReturnValueOnce(applied.promise);
    const test = build(10_000);
    const joining = test.answer();
    await flush();
    await wait(6_000);
    await joining;
    network(CELLULAR, WIFI);
    await flush();
    applied.reject(new Error('closed'));
    await flush();
    report('connected');
    await wait(60_000);
    expectActive(test);
    expect(requests()).toEqual(NONE);
  });

  it('keeps the mute, the hold and the speaker of the session it took over', async () => {
    service.acceptRtc.mockResolvedValueOnce('none');
    const test = build();
    const joining = test.answer();
    await flush();
    const available = ['earpiece' as const, 'speaker' as const];
    test.store.dispatch(setMuted(true));
    test.store.dispatch(setOnHold(true));
    test.store.dispatch(setAudioRoute({ current: 'speaker', available }));
    engine.setMuted.mockClear();
    service.rtcOffer.mockReturnValueOnce(new Promise(() => {}));
    connect();
    await joining;
    // The phone left the speaker when the old session closed.
    test.store.dispatch(setAudioRoute({ current: 'earpiece', available }));
    await flush();
    await wait(200);
    network(CELLULAR, WIFI);
    // Before the new connection exists: it must not open with a live microphone.
    expect(engine.replaceConnection).not.toHaveBeenCalled();
    expect(engine.setMuted).toHaveBeenLastCalledWith(true);
    expect(engine.setHold).toHaveBeenLastCalledWith(true);
    await flush();
    report('connected');
    await flush();
    expect(engine.setSpeaker.mock.calls).toEqual([[true]]);
    expectActive(test);
  });
});

describe('a phone that is offline when the watch starts', () => {
  beforeEach(() => {
    (watchNetwork as jest.Mock).mockImplementation(listener => {
      network = listener;
      listener(OFFLINE, null);
      return () => {};
    });
  });
  const answerOffline = async () => {
    service.acceptRtc.mockResolvedValueOnce('none');
    const test = build(3_000);
    await test.answer();
    await flush();
    // It could only fail, which would end the call.
    expect(service.rtcOffer).not.toHaveBeenCalled();
    await wait(19_900);
    expectActive(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
    return test;
  };

  it('reconnects when the network returns', async () => {
    const test = await answerOffline();
    network(WIFI, OFFLINE);
    await flush();
    expect(engine.applyAnswer).toHaveBeenCalledTimes(1);
    report('connected');
    await wait(60_000);
    expectActive(test);
    expect(requests()).toEqual(NONE);
  });

  it('ends the call after 20 seconds without it', async () => {
    const test = await answerOffline();
    await wait(100);
    expectClean(test);
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([CONNECTION_LOST]);
  });
});

describe('a reconnect of an answered call', () => {
  const answered = async () => {
    const test = build();
    await answerSlowly(test);
    return test;
  };

  it('replaces the limit on the audio with its own', async () => {
    const test = await answered();
    await wait(10_000);
    network(OFFLINE, WIFI);
    await wait(19_999);
    expectActive(test);
    expect(notices()).toEqual([]);
    engine.hasConnectionFailed.mockReturnValue(true);
    await wait(1);
    await wait(60_000);
    expectClean(test);
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([CONNECTION_LOST]);
  });

  it('gives a single notice when the phone slept past the limit', async () => {
    const test = await answered();
    report('disconnected');
    engine.hasConnectionFailed.mockReturnValue(true);
    jest.setSystemTime(Date.now() + 60_000);
    report('failed');
    await flush();
    expectClean(test);
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([CONNECTION_LOST]);
  });

  it('closes without a request when its offer gets a 409', async () => {
    const test = await answered();
    service.rtcOffer.mockRejectedValueOnce(httpError(409));
    network(CELLULAR, WIFI);
    await flush();
    await wait(60_000);
    expectClean(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([ENDED]);
  });
});

describe('a converter without the connection of this device', () => {
  beforeEach(() => service.acceptRtc.mockResolvedValue('none'));

  it('makes a new offer, detached from the join, and keeps the audio choices', async () => {
    const test = build();
    const joining = test.answer();
    await flush();
    test.store.dispatch(setMuted(true));
    test.store.dispatch(setSpeakerOn(true));
    const offer = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(offer.promise);
    // The old connection counts for nothing.
    engine.hasConnectionFailed.mockReturnValueOnce(false).mockReturnValue(true);
    connect();
    await expect(joining).resolves.toEqual({ status: 'joined' });
    expectActive(test);
    await flush();
    expect(service.rtcConfig).toHaveBeenCalledTimes(2);
    expect(engine.createOffer.mock.calls).toEqual([
      [SERVERS, { requireRelay: true }],
      [SERVERS, { requireRelay: true }],
    ]);
    expect(service.rtcOffer).toHaveBeenCalledTimes(2);
    expect(service.rtcOffer.mock.calls[1][6]).not.toBe(service.rtcOffer.mock.calls[0][6]);
    expect(service.rtcOffer.mock.calls[1][4]).toBe(Date.now() + 20_000);
    expect(service.rtcOffer.mock.calls[1][5]!()).toBe(true);
    engine.setMuted.mockClear();
    offer.resolve('answer');
    await flush();
    expect(engine.applyAnswer).toHaveBeenCalledTimes(2);
    expect(engine.setMuted).toHaveBeenLastCalledWith(true);
    expect(engine.setSpeaker).toHaveBeenLastCalledWith(true);
    connect();
    await wait(60_000);
    expectActive(test);
    expect(service.acceptRtc).toHaveBeenCalledTimes(1);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });

  const reoffer = async (before: (test: Test) => void) => {
    const test = build();
    const joining = test.answer();
    await flush();
    before(test);
    const offer = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(offer.promise);
    connect();
    await joining;
    await flush();
    engine.setSpeaker.mockClear();
    engine.setHold.mockClear();
    const finish = async () => {
      await wait(200);
      offer.resolve('answer');
      await flush();
    };
    return { test, finish };
  };
  const route = (current: 'earpiece' | 'speaker' | 'bluetooth') =>
    setAudioRoute({ current, available: ['earpiece', 'speaker', 'bluetooth'] });

  // What the phone reports when the old session closes.
  it.each(['earpiece', 'bluetooth'] as const)(
    'restores the speaker after the phone fell back to %s',
    async fallback => {
      const { test, finish } = await reoffer(({ store }) => store.dispatch(route('speaker')));
      test.store.dispatch(route(fallback));
      await finish();
      expect(engine.setSpeaker.mock.calls).toEqual([[true]]);
    },
  );

  it('respects a route the user chose after that', async () => {
    const { test, finish } = await reoffer(({ store }) => store.dispatch(route('speaker')));
    test.store.dispatch(route('earpiece'));
    await wait(200);
    test.store.dispatch(route('bluetooth'));
    await finish();
    expect(engine.setSpeaker).not.toHaveBeenCalled();
  });

  it('does not turn on a speaker that was off', async () => {
    const { finish } = await reoffer(() => {});
    await finish();
    expect(engine.setSpeaker).not.toHaveBeenCalled();
  });

  it('keeps the hold', async () => {
    const { finish } = await reoffer(({ store }) => store.dispatch(setOnHold(true)));
    await finish();
    expect(engine.setHold.mock.calls).toEqual([[true]]);
  });

  it('limits the audio even if the old connection had connected', async () => {
    const test = build();
    const joining = test.answer();
    await flush();
    connect();
    await joining;
    await wait(20_000);
    expectClean(test);
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([CONNECT_FAILED]);
  });

  it.each<[string, () => void]>([
    ['rtc_config', () => service.rtcConfig.mockRejectedValueOnce(noResponse)],
    ['the offer', () => engine.createOffer.mockRejectedValueOnce(new RelayUnavailableError())],
    ['rtc_offer (500)', () => service.rtcOffer.mockRejectedValueOnce(httpError(500))],
    ['rtc_offer (404)', () => service.rtcOffer.mockRejectedValueOnce(httpError(404))],
    ['the answer', () => engine.applyAnswer.mockRejectedValueOnce(new Error('sdp'))],
  ])('ends the call once when the new offer fails: %s', async (_, arrange) => {
    const test = build();
    const joining = test.answer();
    await flush();
    arrange();
    engine.hasConnectionFailed.mockReturnValueOnce(false).mockReturnValue(true);
    connect();
    await expect(joining).resolves.toEqual({ status: 'joined' });
    await flush();
    await wait(60_000);
    expectClean(test);
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([CONNECT_FAILED]);
  });

  it('closes without a request when the new offer gets a 409', async () => {
    const test = build();
    const joining = test.answer();
    await flush();
    test.store.dispatch(setSpeakerOn(true));
    const offer = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(offer.promise);
    connect();
    await expect(joining).resolves.toEqual({ status: 'joined' });
    await flush();
    engine.hangup.mockClear();
    offer.reject(httpError(409));
    await flush();
    await wait(60_000);
    expectClean(test);
    expect(test.calls().audioRoute.current).toBe('earpiece');
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([GONE]);
  });

  it.each([
    ['settles', (sdp: ReturnType<typeof deferred<string>>) => sdp.resolve('v=0 offer')],
    [
      'fails',
      (sdp: ReturnType<typeof deferred<string>>) => sdp.reject(new RelayUnavailableError()),
    ],
  ])('sends and reports nothing when the engine %s after the end', async (_, settle) => {
    const test = build();
    const joining = test.answer();
    await flush();
    const sdp = deferred<string>();
    engine.createOffer.mockReturnValueOnce(sdp.promise);
    connect();
    await joining;
    await flush();
    await test.run(callActions.endCall()).unwrap();
    await wait(6_000);
    settle(sdp);
    await flush();
    expect(service.rtcOffer).toHaveBeenCalledTimes(1);
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([]);
  });

  const withOpenOffer = async () => {
    const test = build();
    const joining = test.answer();
    await flush();
    const offer = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(offer.promise);
    connect();
    await joining;
    await flush();
    engine.applyAnswer.mockClear();
    return { test, offer };
  };

  it.each([
    ['succeeds', (offer: ReturnType<typeof deferred<string>>) => offer.resolve('answer')],
    ['fails', (offer: ReturnType<typeof deferred<string>>) => offer.reject(httpError(500))],
  ])('is silent when the user ended the call and the offer %s later', async (_, settle) => {
    const { test, offer } = await withOpenOffer();
    await test.run(callActions.endCall()).unwrap();
    expect(service.rtcOffer.mock.calls[1][5]!()).toBe(false);
    settle(offer);
    await wait(60_000);
    expectClean(test);
    expect(engine.applyAnswer).not.toHaveBeenCalled();
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([]);
  });

  it('ends once when the time runs out during the new offer', async () => {
    const { test, offer } = await withOpenOffer();
    await wait(20_000);
    offer.reject(noResponse);
    await wait(60_000);
    expectClean(test);
    expect(engine.applyAnswer).not.toHaveBeenCalled();
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([CONNECT_FAILED]);
  });

  it('does not open the audio again for a call that ended during rtc_config', async () => {
    const test = build();
    const joining = test.answer();
    await flush();
    const config = deferred<{ enabled: true; iceServers: typeof SERVERS }>();
    service.rtcConfig.mockReturnValueOnce(config.promise);
    connect();
    await joining;
    terminated(test);
    config.resolve({ enabled: true, iceServers: SERVERS });
    await wait(60_000);
    expectClean(test);
    expect(engine.createOffer).toHaveBeenCalledTimes(1);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });

  it('leaves a newer engine session alone', async () => {
    const { test, offer } = await withOpenOffer();
    await callEngine.whatsapp.createOffer();
    offer.reject(httpError(500));
    await flush();
    expectActive(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });
});

describe('with less than 4 seconds of the turn left', () => {
  it('accepts first and offers afterwards', async () => {
    const test = build(3_999);
    await expect(test.answer()).resolves.toEqual({ status: 'joined' });
    await flush();
    expect(steps).toEqual([
      'rtcConfig',
      'microphone',
      'acceptRtc',
      'rtcConfig',
      'createOffer',
      'rtcOffer',
      'applyAnswer',
    ]);
    expect(service.rtcOffer.mock.calls[0][4]).toBe(Date.now() + 20_000);
    expect(engine.createOffer.mock.calls).toEqual([[SERVERS, { requireRelay: true }]]);
    connect();
    await wait(60_000);
    expectActive(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([]);
  });

  it('keeps the usual order with 4 seconds', async () => {
    const joining = build(4_000).answer();
    await flush();
    expect(service.rtcOffer).toHaveBeenCalledTimes(1);
    expect(service.acceptRtc).not.toHaveBeenCalled();
    connect();
    await joining;
  });

  it('does not claim a call without the microphone', async () => {
    askMicrophone.mockRejectedValueOnce(micDenied());
    const test = build(3_000);
    await expect(test.answer()).rejects.toMatchObject({ name: 'MicrophoneDeniedError' });
    expect(service.acceptRtc).not.toHaveBeenCalled();
    expect(requests()).toEqual(NONE);
  });

  it('passes the call on without the converter', async () => {
    service.rtcConfig.mockRejectedValueOnce(noResponse);
    const test = build(3_000);
    await expect(test.answer()).resolves.toEqual({ status: 'already_ended' });
    expect(service.acceptRtc).not.toHaveBeenCalled();
    expect(requests()).toEqual(PASS);
    expect(notices()).toEqual([CONNECT_FAILED]);
  });

  it.each<[number, object, string, string]>([
    [404, NONE, GONE, 'answered_elsewhere'],
    [422, TERMINATE, CONNECT_FAILED, 'already_ended'],
  ])('treats a %i of accept as usual', async (status, sent, notice, result) => {
    service.acceptRtc.mockRejectedValueOnce(httpError(status));
    const test = build(3_000);
    await expect(test.answer()).resolves.toEqual({ status: result });
    expect(test.calls().calls).toEqual([]);
    expect(service.rtcOffer).not.toHaveBeenCalled();
    expect(requests()).toEqual(sent);
    expect(notices()).toEqual([notice]);
  });

  it('offers too when a lookup tells that the accept arrived', async () => {
    service.acceptRtc.mockRejectedValueOnce(noResponse);
    service.callState.mockResolvedValue(MINE);
    const test = build(3_000);
    await expect(test.answer()).resolves.toEqual({ status: 'joined' });
    await flush();
    expect(service.rtcOffer).toHaveBeenCalledTimes(1);
    expectActive(test);
  });

  it('closes without a request when the offer gets a 409', async () => {
    service.rtcOffer.mockRejectedValueOnce(httpError(409));
    const test = build(3_000);
    await expect(test.answer()).resolves.toEqual({ status: 'joined' });
    await flush();
    expectClean(test);
    expect(requests()).toEqual(NONE);
    expect(notices()).toEqual([GONE]);
  });

  it.each<[string, (gate: Promise<never>) => void]>([
    ['rtc_config', gate => service.rtcConfig.mockReturnValueOnce(gate)],
    ['the microphone prompt', gate => askMicrophone.mockReturnValueOnce(gate)],
  ])('leaves the pass to upstream when given up during %s', async (_, arrange) => {
    const gate = deferred<never>();
    arrange(gate.promise);
    const test = build(3_000);
    const joining = test.answer();
    await flush();
    const ending = giveUp(test);
    gate.resolve(undefined as never);
    await expect(joining).resolves.toEqual({ status: 'already_ended' });
    await ending;
    expectClean(test);
    expect(service.acceptRtc).not.toHaveBeenCalled();
    expect(requests()).toEqual(PASS);
    expect(notices()).toEqual([]);
  });

  it('ends a call accepted after the user gave up, without an offer', async () => {
    const accept = deferred<ArqosRtcState>();
    service.acceptRtc.mockReturnValueOnce(accept.promise);
    const test = build(3_000);
    const joining = test.answer();
    await flush();
    const ending = giveUp(test);
    accept.resolve('none');
    await expect(joining).resolves.toEqual({ status: 'already_ended' });
    await ending;
    await wait(60_000);
    expectClean(test);
    expect(engine.createOffer).not.toHaveBeenCalled();
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([]);
  });

  it('ends the call when the offer fails', async () => {
    service.rtcOffer.mockRejectedValueOnce(httpError(422));
    const test = build(3_000);
    await expect(test.answer()).resolves.toEqual({ status: 'joined' });
    await flush();
    expectClean(test);
    expect(requests()).toEqual(TERMINATE);
    expect(notices()).toEqual([CONNECT_FAILED]);
  });
});

describe('findClaim', () => {
  const find = (test: Test) => findClaim(test.calls().calls[0], test.getState);
  const RINGING = { ...MINE, call_status: 'ringing', call_device_id: undefined };

  it.each<[string, ArqosCallState, string]>([
    ['this device', MINE, 'claimed'],
    ['another device of the user', { ...MINE, call_device_id: 'app:other' }, 'gone'],
    ['the web panel', { ...MINE, call_device_id: null }, 'gone'],
    ['a device the server does not name', { ...MINE, call_device_id: undefined }, 'unnamed'],
    ['another agent', { ...MINE, call_agent_id: 2 }, 'gone'],
    ['another agent, ringing', { ...RINGING, call_agent_id: 2 }, 'gone'],
    ['another call', { ...MINE, call_sid: 'wzz.2' }, 'gone'],
    ['nobody: it is over', { ...MINE, call_status: 'completed' }, 'gone'],
  ])('asks once when the call belongs to %s', async (_, state, expected) => {
    service.callState.mockResolvedValue(state);
    await expect(find(build())).resolves.toBe(expected);
    expect(service.callState).toHaveBeenCalledTimes(1);
  });

  it.each<[string, (ArqosCallState | null)[], string]>([
    ['rings until the last try', [RINGING, RINGING, RINGING], 'ringing'],
    ['arrives late', [RINGING, null, MINE], 'claimed'],
    ['rang, with no news since', [RINGING, null, null], 'unknown'],
    ['rang at the last of the tries', [RINGING, null, RINGING], 'ringing'],
    ['cannot be looked up', [null, null, null], 'unknown'],
  ])('asks 3 times, 3 seconds apart, about a call that %s', async (_, states, expected) => {
    states.forEach(state =>
      state
        ? service.callState.mockResolvedValueOnce(state)
        : service.callState.mockRejectedValueOnce(noResponse),
    );
    const finding = find(build());
    await flush();
    await wait(2_999);
    expect(service.callState).toHaveBeenCalledTimes(1);
    await wait(1);
    expect(service.callState).toHaveBeenCalledTimes(2);
    await wait(3_000);
    await expect(finding).resolves.toBe(expected);
    expect(service.callState).toHaveBeenCalledTimes(3);
  });

  it('gives up 15 seconds after the start, whatever is still open', async () => {
    const last = deferred<ArqosCallState>();
    service.callState
      .mockResolvedValueOnce(RINGING)
      .mockResolvedValueOnce(RINGING)
      .mockReturnValueOnce(last.promise);
    let result: string | undefined;
    find(build()).then(value => {
      result = value;
    });
    await flush();
    await wait(3_000);
    await wait(3_000);
    await wait(8_999);
    expect(result).toBeUndefined();
    await wait(1);
    expect(result).toBe('unknown');
  });

  it('starts no lookup after that', async () => {
    const first = deferred<ArqosCallState>();
    service.callState.mockReturnValueOnce(first.promise);
    const finding = find(build());
    await flush();
    await wait(15_000);
    await expect(finding).resolves.toBe('unknown');
    first.reject(noResponse);
    await flush();
    await wait(10_000);
    expect(service.callState).toHaveBeenCalledTimes(1);
  });

  it('claims nothing for a user who signed out meanwhile', async () => {
    const lookup = deferred<ArqosCallState>();
    service.callState.mockReturnValueOnce(lookup.promise);
    const test = build();
    const finding = find(test);
    await flush();
    test.store.dispatch({ type: 'test/logout' });
    lookup.resolve(MINE);
    await expect(finding).resolves.toBe('unknown');
  });
});

it('sends nothing for a call removed while the answer was prepared', async () => {
  const sdp = deferred<string>();
  engine.createOffer.mockReturnValueOnce(sdp.promise);
  const test = build();
  const joining = test.answer();
  await flush();
  test.store.dispatch(removeCall(SID));
  sdp.resolve('v=0 offer');
  await expect(joining).resolves.toEqual({ status: 'already_ended' });
  expectClean(test);
  expect(service.rtcOffer).not.toHaveBeenCalled();
  expect(requests()).toEqual(NONE);
});
