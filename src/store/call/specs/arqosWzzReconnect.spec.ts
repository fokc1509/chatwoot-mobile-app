import { combineReducers, configureStore } from '@reduxjs/toolkit';

import { apiService } from '@/services/APIService';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import { getLastCallStats, resetCallDebug } from '@/services/voice/callDebug';
import { callEngine } from '@/services/voice/callEngine';
import { callLogger } from '@/services/voice/callLogger';
import { watchNetwork, type NetworkState } from '@/services/voice/networkChanges';
import { webrtcEngine, type ConnectionWatcher } from '@/services/voice/webrtcEngine';
import type { AppDispatch, RootState } from '@/store';
import { showToast as toast } from '@/utils/toastUtils';

import arqosReconnect, {
  reconnectEnded,
  reconnectStarted,
  selectIsReconnecting,
} from '../arqosReconnectSlice';
import { followSpeaker } from '../arqosSpeaker';
import { stopWatchingWzzCall, watchWzzCall } from '../arqosWzzReconnect';
import calls, { addCall, removeCall, setAudioRoute, setMuted, setOnHold } from '../callSlice';

let mockIsDev = true;
jest.mock('@/utils/appIdentity', () => ({ getAppIdentity: () => ({ isDev: mockIsDev }) }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
let mockUuids = 0;
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => `offer-${++mockUuids}`) }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/services/voice/networkChanges', () => ({ watchNetwork: jest.fn() }));
jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/utils/subscriptionDeviceId', () => ({
  getSubscriptionDeviceId: jest.fn(async () => 'app:this-phone'),
}));
jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: {
    rtcConfig: jest.fn(),
    rtcOffer: jest.fn(),
    resetRtcConfig: jest.fn(),
  },
}));
jest.mock('@/services/voice/webrtcEngine', () => ({
  webrtcEngine: {
    createOffer: jest.fn(async () => 'v=0 first'),
    replaceConnection: jest.fn(),
    watchConnection: jest.fn(),
    applyAnswer: jest.fn(),
    hangup: jest.fn(async () => {}),
    setMuted: jest.fn(async () => {}),
    setSpeaker: jest.fn(async () => {}),
    setHold: jest.fn(async () => {}),
  },
}));

const SID = 'wzz.1';
const SERVERS = [{ urls: 'turn:turn.test', username: 'u', credential: 'c' }];
const LOST = 'CONVERSATION.CALLS.ARQOS.CONNECTION_LOST';
const LIMIT = 20_000;
const WIFI = { type: 'wifi', isOnline: true };
const CELLULAR = { type: 'cellular', isOnline: true };
const NONE = { type: 'none', isOnline: false };

const service = ArqosCallService as jest.Mocked<typeof ArqosCallService>;
const engine = webrtcEngine as jest.Mocked<typeof webrtcEngine>;
const showToast = toast as jest.MockedFunction<typeof toast>;
const watchNetworkMock = watchNetwork as jest.Mock;
const debug = callLogger.debug as jest.Mock;

let steps: string[] = [];
let report: ConnectionWatcher = () => {};
let network: (now: NetworkState, before: NetworkState | null) => void = () => {};
const unsubscribe = jest.fn();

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
/** In steps, so that timers set by promises on the way also run. */
const wait = async (ms: number) => {
  await flush();
  for (let left = ms; left > 0; left -= 500) {
    jest.advanceTimersByTime(Math.min(500, left));
    // eslint-disable-next-line no-await-in-loop
    await flush();
  }
};
const httpError = (status: number) => ({ response: { status }, message: 'v=0 turn:1.2.3.4' });

const build = async () => {
  const store = configureStore({
    reducer: combineReducers({
      calls,
      arqosReconnect,
      auth: (
        state: { user: object | null } = { user: { id: 1, account_id: 3 } },
        action: { type: string },
      ) => (action.type === 'auth/logout' ? { user: null } : state),
    }),
  });
  store.dispatch(
    addCall({
      callSid: SID,
      backend: 'arqos',
      provider: 'whatsapp',
      media: 'wzz',
      callDirection: 'inbound',
      isActive: true,
      inboxId: 7,
      accountId: 3,
    }),
  );
  await callEngine.whatsapp.createOffer(SERVERS, { requireRelay: true });
  const getState = store.getState as unknown as () => RootState;
  const on = {
    stopAudioLimit: jest.fn(),
    onAnswered: jest.fn(),
    closeEnded: jest.fn(),
    endCall: jest.fn(),
  };
  const watch = () =>
    watchWzzCall({
      call: { callSid: SID, inboxId: 7, accountId: 3 },
      dispatch: store.dispatch as unknown as AppDispatch,
      getState,
      ...on,
    });
  watch();
  const isReconnecting = () => selectIsReconnecting(getState(), SID);
  return { store, getState, on, watch, isReconnecting };
};
type Test = Awaited<ReturnType<typeof build>>;

const offers = () => service.rtcOffer.mock.calls;
const notices = () => showToast.mock.calls.map(([{ message }]) => message);
const setRoute = (test: Test, current: 'speaker' | 'earpiece' | 'bluetooth') =>
  test.store.dispatch(setAudioRoute({ current, available: ['earpiece', 'speaker', 'bluetooth'] }));

const expectNothingEnded = ({ on }: Test) => {
  expect(notices()).toEqual([]);
  expect(on.endCall).not.toHaveBeenCalled();
  expect(on.closeEnded).not.toHaveBeenCalled();
};
const expectStopped = (test: Test) => {
  expect(test.isReconnecting()).toBe(false);
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(0);
};
const expectEndedOnce = (test: Test) => {
  expect(notices()).toEqual([LOST]);
  expect(test.on.endCall).toHaveBeenCalledTimes(1);
  expect(test.on.closeEnded).not.toHaveBeenCalled();
  expectStopped(test);
};

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate'] });
  jest.clearAllMocks();
  mockIsDev = true;
  resetCallDebug();
  steps = [];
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
  engine.replaceConnection.mockReset().mockImplementation(step('replaceConnection', 'v=0 new'));
  engine.applyAnswer.mockReset().mockImplementation(step('applyAnswer', undefined));
  engine.watchConnection.mockReset().mockImplementation(watcher => {
    report = watcher;
    watcher('connected');
  });
  watchNetworkMock.mockReset().mockImplementation(listener => {
    network = listener;
    listener(WIFI, null);
    return unsubscribe;
  });
});

afterEach(() => {
  stopWatchingWzzCall();
  // The same everywhere: nothing secret or personal reaches the log.
  expect(debug.mock.calls.flat().join('\n')).not.toMatch(/v=0|turn|candidate|\d+\.\d+\.\d+\.\d+/);
  jest.useRealTimers();
});

describe('the state', () => {
  const root = (state?: ReturnType<typeof arqosReconnect>) =>
    ({ arqosReconnect: state }) as unknown as RootState;

  it('tells which call is reconnecting', () => {
    const started = arqosReconnect(undefined, reconnectStarted(SID));
    expect(selectIsReconnecting(root(started), SID)).toBe(true);
    expect(selectIsReconnecting(root(started), 'other')).toBe(false);
    expect(selectIsReconnecting(root(started))).toBe(false);
    expect(selectIsReconnecting(root(arqosReconnect(started, reconnectEnded())), SID)).toBe(false);
    const signedOut = arqosReconnect(started, { type: 'auth/logout' });
    expect(selectIsReconnecting(root(signedOut), SID)).toBe(false);
  });

  it('tolerates a state without the slice', () => {
    expect(selectIsReconnecting(root(), SID)).toBe(false);
    expect(selectIsReconnecting(root())).toBe(false);
  });
});

describe('triggers', () => {
  it('does nothing for a connected call and the first network report', async () => {
    const test = await build();
    await wait(30_000);
    expect(steps).toEqual([]);
    expect(test.on.stopAudioLimit).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('forgives a disconnection of less than 2 seconds', async () => {
    const test = await build();
    report('disconnected');
    await wait(1_999);
    report('connected');
    await wait(30_000);
    expect(steps).toEqual([]);
    expect(test.on.stopAudioLimit).not.toHaveBeenCalled();
    expectNothingEnded(test);
  });

  it('reconnects after 2 seconds of disconnection, once', async () => {
    const test = await build();
    report('disconnected');
    await wait(1_999);
    expect(steps).toEqual([]);
    expect(test.isReconnecting()).toBe(false);
    await wait(1);
    expect(service.rtcConfig).toHaveBeenCalledTimes(1);
    expect(test.isReconnecting()).toBe(true);
    expect(test.on.stopAudioLimit).toHaveBeenCalledTimes(1);
  });

  it.each(['failed', 'closed'] as const)('reconnects at once when %s', async state => {
    const test = await build();
    report(state);
    expect(service.rtcConfig).toHaveBeenCalledTimes(1);
    expect(test.isReconnecting()).toBe(true);
    expect(test.on.stopAudioLimit).toHaveBeenCalledTimes(1);
  });

  it('reconnects at once when the connection had failed before the watch', async () => {
    engine.watchConnection.mockImplementation(watcher => {
      report = watcher;
      watcher('failed');
    });
    await build();
    await flush();
    expect(offers()).toHaveLength(1);
  });

  it('reconnects at once on another network, with the connection still up', async () => {
    const test = await build();
    network(CELLULAR, WIFI);
    expect(service.rtcConfig).toHaveBeenCalledTimes(1);
    expect(test.isReconnecting()).toBe(true);
    // The old connection no longer counts.
    report('connected');
    await flush();
    expect(offers()).toHaveLength(1);
    expect(test.isReconnecting()).toBe(true);
  });

  it('stops at once when there is no session', async () => {
    engine.watchConnection.mockImplementation(watcher => watcher('released'));
    expectStopped(await build());
  });
});

describe('an attempt', () => {
  it('asks for the converter of the line that carries the call', async () => {
    const test = await build();
    watchWzzCall({
      call: { callSid: SID, inboxId: 7, accountId: 3, line: 'secondary' },
      dispatch: test.store.dispatch as unknown as AppDispatch,
      getState: test.getState,
      ...test.on,
    });
    network(CELLULAR, WIFI);
    await flush();
    expect(service.rtcConfig.mock.calls).toEqual([[7, 3, 'secondary']]);
    expect(service.rtcOffer).toHaveBeenCalledTimes(1);
  });

  it('sends the steps in order and ends with the connection', async () => {
    const test = await build();
    const lostAt = Date.now();
    report('disconnected');
    await wait(2_000);
    expect(steps).toEqual(['rtcConfig', 'replaceConnection', 'rtcOffer', 'applyAnswer']);
    expect(service.rtcConfig).toHaveBeenCalledWith(7, 3);
    expect(engine.replaceConnection).toHaveBeenCalledWith(SERVERS, { requireRelay: true });
    expect(service.rtcOffer).toHaveBeenCalledWith(
      7,
      SID,
      'v=0 new',
      3,
      lostAt + LIMIT,
      expect.any(Function),
      expect.stringMatching(/^offer-/),
      expect.any(AbortSignal),
    );
    expect(engine.applyAnswer).toHaveBeenCalledWith('answer a=setup:active');
    expect(test.on.onAnswered).toHaveBeenCalledTimes(1);
    expect(test.isReconnecting()).toBe(true);
    report('connected');
    await flush();
    expect(test.isReconnecting()).toBe(false);
    expect(jest.getTimerCount()).toBe(0);
    await wait(60_000);
    expect(offers()).toHaveLength(1);
    expectNothingEnded(test);
    const logged = debug.mock.calls.map(([text]) => text);
    expect(logged).toEqual([
      'reconnect: lost',
      'reconnect: offer',
      'reconnect: answered',
      'reconnect: done',
    ]);
  });

  it('counts a connection made before the answer was fully applied', async () => {
    const test = await build();
    const applying = deferred();
    engine.applyAnswer.mockReturnValueOnce(applying.promise);
    report('failed');
    await flush();
    report('connected');
    expect(test.isReconnecting()).toBe(true);
    applying.resolve();
    await flush();
    expect(test.on.onAnswered).toHaveBeenCalledTimes(1);
    expect(test.isReconnecting()).toBe(false);
  });

  it('is the only one while equal reports repeat', async () => {
    const offer = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(offer.promise);
    await build();
    report('failed');
    await flush();
    report('failed');
    report('disconnected');
    network(WIFI, WIFI);
    await wait(5_000);
    expect(service.rtcConfig).toHaveBeenCalledTimes(1);
    expect(offers()).toHaveLength(1);
  });

  it.each([
    ['a 502', () => service.rtcOffer.mockRejectedValueOnce(httpError(502))],
    ['no response', () => service.rtcConfig.mockRejectedValueOnce(new Error('timeout'))],
    ['no relay', () => engine.replaceConnection.mockRejectedValueOnce(new Error('no relay'))],
    ['an answer not applied', () => engine.applyAnswer.mockRejectedValueOnce(new Error('sdp'))],
  ])('tries again 1 second after %s, with another offer', async (_name, fail) => {
    const test = await build();
    fail();
    report('failed');
    await wait(999);
    expect(service.rtcConfig).toHaveBeenCalledTimes(1);
    await wait(1);
    expect(service.rtcConfig).toHaveBeenCalledTimes(2);
    const ids = offers().map(args => args[6]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(offers().map(args => args[4])).size).toBe(1);
    report('connected');
    await flush();
    expect(test.isReconnecting()).toBe(false);
    expectNothingEnded(test);
  });

  it('tries again when the new connection fails, or takes 8 seconds', async () => {
    await build();
    report('failed');
    await flush();
    report('failed');
    await wait(1_000);
    expect(offers()).toHaveLength(2);
    await wait(7_999);
    expect(offers()).toHaveLength(2);
    await wait(1_000);
    expect(offers()).toHaveLength(2);
    await wait(1);
    expect(offers()).toHaveLength(3);
  });

  it('gives way to a new one on another network', async () => {
    const test = await build();
    const first = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(first.promise);
    network(CELLULAR, WIFI);
    await flush();
    const canRetry = offers()[0][5]!;
    expect(canRetry()).toBe(true);
    network(WIFI, CELLULAR);
    expect(canRetry()).toBe(false);
    await flush();
    expect(offers()).toHaveLength(2);
    expect(engine.applyAnswer).toHaveBeenCalledTimes(1);
    first.resolve('late answer');
    await flush();
    expect(engine.applyAnswer).toHaveBeenCalledTimes(1);
    expect(test.on.onAnswered).toHaveBeenCalledTimes(1);
  });

  it('ignores the late failure of an abandoned one', async () => {
    const test = await build();
    const first = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(first.promise);
    network(CELLULAR, WIFI);
    await flush();
    network(WIFI, CELLULAR);
    await flush();
    first.reject(httpError(409));
    await wait(1_500);
    expect(offers()).toHaveLength(2);
    expectNothingEnded(test);
  });

  it.each<[string, number, (test: Test) => void]>([
    ['another network', 2, () => network(WIFI, CELLULAR)],
    ['no network', 1, () => network(NONE, CELLULAR)],
    ['the end of the watch', 1, () => stopWatchingWzzCall()],
    ['the end of the call', 1, ({ store }) => store.dispatch(removeCall(SID))],
  ])(
    'cancels its open request on %s, without a notice or an end',
    async (_name, total, abandon) => {
      const test = await build();
      service.rtcOffer.mockImplementationOnce(
        (...args) =>
          new Promise((_, reject) => {
            args[7]!.addEventListener('abort', () =>
              reject(Object.assign(new Error('canceled'), { name: 'CanceledError' })),
            );
          }),
      );
      network(CELLULAR, WIFI);
      await flush();
      const signal = offers()[0][7]!;
      expect(signal.aborted).toBe(false);
      abandon(test);
      // A call that is gone is only noticed at the next report.
      report('failed');
      expect(signal.aborted).toBe(true);
      await wait(1_500);
      // Not a failure to retry: only another network makes a new offer.
      expect(offers()).toHaveLength(total);
      expect(debug.mock.calls.flat().join()).not.toContain('failed (rtc_offer)');
      expectNothingEnded(test);
    },
  );

  it('goes on with the old connection, which recovers after a refused replacement', async () => {
    const test = await build();
    // Refuses at once, before it touches the connection.
    engine.replaceConnection.mockImplementation(() => {
      throw new Error('no servers');
    });
    report('disconnected');
    await wait(2_000);
    expect(engine.replaceConnection).toHaveBeenCalledTimes(1);
    expect(test.isReconnecting()).toBe(true);
    report('connected');
    await wait(30_000);
    expect(test.isReconnecting()).toBe(false);
    expect(engine.replaceConnection).toHaveBeenCalledTimes(1);
    expectNothingEnded(test);
  });

  it('repeats an offer under its id, and gives a new connection another', async () => {
    const { ArqosCallService: real } = jest.requireActual<
      typeof import('@/services/voice/arqos/arqosCallService')
    >('@/services/voice/arqos/arqosCallService');
    service.rtcOffer.mockImplementation((...args) => real.rtcOffer(...args));
    const post = (apiService.post as jest.Mock).mockReset();
    post.mockImplementation(async (_url, { offer_id }) => ({ data: { sdp: 'answer', offer_id } }));
    post.mockRejectedValueOnce(httpError(502));
    const ids = () => post.mock.calls.map(([, body]) => body.offer_id);
    const test = await build();

    network(CELLULAR, WIFI);
    await wait(500);
    expect(ids()).toHaveLength(2);
    expect(ids()[1]).toBe(ids()[0]);
    expect(engine.replaceConnection).toHaveBeenCalledTimes(1);
    expect(engine.applyAnswer).toHaveBeenCalledTimes(1);

    network(WIFI, CELLULAR);
    await flush();
    expect(engine.replaceConnection).toHaveBeenCalledTimes(2);
    expect(ids()).toHaveLength(3);
    expect(ids()[2]).not.toBe(ids()[0]);
    report('connected');
    await flush();
    expect(test.isReconnecting()).toBe(false);
    expectNothingEnded(test);
  });

  it('does not wait for the servers asked for on the old network', async () => {
    await build();
    service.rtcConfig.mockReturnValueOnce(new Promise(() => {}));
    network(CELLULAR, WIFI);
    await flush();
    expect(service.resetRtcConfig).not.toHaveBeenCalled();
    network(WIFI, CELLULAR);
    expect(service.resetRtcConfig).toHaveBeenCalledTimes(1);
    await flush();
    expect(offers()).toHaveLength(1);
    network(CELLULAR, WIFI);
    expect(service.resetRtcConfig).toHaveBeenCalledTimes(1);
  });

  it('waits for the network, then goes at once', async () => {
    const test = await build();
    network(NONE, WIFI);
    expect(test.isReconnecting()).toBe(true);
    report('failed');
    await wait(5_000);
    expect(steps).toEqual([]);
    network(WIFI, NONE);
    expect(service.rtcConfig).toHaveBeenCalledTimes(1);
    await flush();
    expect(offers()).toHaveLength(1);
  });

  it('does not wait the second between attempts when the network comes back', async () => {
    await build();
    service.rtcOffer.mockRejectedValueOnce(httpError(502));
    report('failed');
    await flush();
    network(NONE, WIFI);
    await wait(3_000);
    expect(service.rtcConfig).toHaveBeenCalledTimes(1);
    network(CELLULAR, NONE);
    expect(service.rtcConfig).toHaveBeenCalledTimes(2);
  });

  it('is abandoned with its open request when the network goes away', async () => {
    const test = await build();
    const first = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(first.promise);
    report('failed');
    await flush();
    const canRetry = offers()[0][5]!;
    expect(canRetry()).toBe(true);
    network(NONE, WIFI);
    expect(canRetry()).toBe(false);
    first.resolve('late answer');
    await wait(5_000);
    expect(engine.applyAnswer).not.toHaveBeenCalled();
    expect(test.on.onAnswered).not.toHaveBeenCalled();
    expect(offers()).toHaveLength(1);
    network(WIFI, NONE);
    await flush();
    expect(offers()).toHaveLength(2);
  });

  it('takes a first report offline as a loss', async () => {
    watchNetworkMock.mockImplementation(listener => {
      network = listener;
      listener(NONE, null);
      return unsubscribe;
    });
    const test = await build();
    expect(test.isReconnecting()).toBe(true);
    await wait(LIMIT - 1);
    expect(steps).toEqual([]);
    expectNothingEnded(test);
    await wait(1);
    expectEndedOnce(test);
  });

  it('leaves no subscription when that report finds the call gone', async () => {
    const test = await build();
    stopWatchingWzzCall();
    unsubscribe.mockClear();
    test.store.dispatch(removeCall(SID));
    watchNetworkMock.mockImplementation(listener => {
      listener(NONE, null);
      return unsubscribe;
    });
    test.watch();
    expectStopped(test);
  });

  it('waits for the network when the first report was offline', async () => {
    watchNetworkMock.mockImplementation(listener => {
      network = listener;
      listener(NONE, null);
      return unsubscribe;
    });
    const test = await build();
    expect(test.isReconnecting()).toBe(true);
    await wait(3_000);
    expect(steps).toEqual([]);
    network(WIFI, NONE);
    await flush();
    expect(offers()).toHaveLength(1);
  });

  it('keeps the limit of the loss after a second network change', async () => {
    await build();
    const lostAt = Date.now();
    network(CELLULAR, WIFI);
    await wait(3_000);
    network(WIFI, CELLULAR);
    await flush();
    expect(offers().map(args => args[4])).toEqual([lostAt + LIMIT, lostAt + LIMIT]);
  });

  it('is not needed when the last connection completes after 8 seconds', async () => {
    const test = await build();
    report('failed');
    await wait(8_500);
    expect(test.isReconnecting()).toBe(true);
    report('connected');
    expect(test.isReconnecting()).toBe(false);
    await wait(30_000);
    expect(service.rtcConfig).toHaveBeenCalledTimes(1);
    expectNothingEnded(test);
  });

  it('is dropped when the last connection completes while the servers are asked for', async () => {
    const test = await build();
    report('failed');
    await flush();
    const config = deferred<{ enabled: true; iceServers: typeof SERVERS }>();
    service.rtcConfig.mockReturnValueOnce(config.promise);
    await wait(9_000);
    expect(service.rtcConfig).toHaveBeenCalledTimes(2);
    report('connected');
    config.resolve({ enabled: true, iceServers: SERVERS });
    await wait(30_000);
    expect(engine.replaceConnection).toHaveBeenCalledTimes(1);
    expectNothingEnded(test);
  });

  it('stops when the call ends in the callback of the answer', async () => {
    const test = await build();
    test.on.onAnswered.mockImplementation(() => {
      test.store.dispatch(removeCall(SID));
      report('released');
    });
    report('failed');
    await flush();
    expect(test.on.onAnswered).toHaveBeenCalledTimes(1);
    expectStopped(test);
    await wait(30_000);
    expect(offers()).toHaveLength(1);
    expectNothingEnded(test);
  });

  it('goes on when the callback of the answer throws', async () => {
    const test = await build();
    test.on.onAnswered.mockImplementationOnce(() => {
      throw new Error('v=0 candidate');
    });
    report('failed');
    await wait(9_000);
    expect(offers()).toHaveLength(2);
    report('connected');
    await flush();
    expect(test.isReconnecting()).toBe(false);
    expectNothingEnded(test);
  });

  it('logs the status of a failure, or its step', async () => {
    await build();
    service.rtcOffer.mockRejectedValueOnce(httpError(502));
    engine.applyAnswer.mockRejectedValueOnce(new Error('v=0 candidate'));
    report('failed');
    await wait(1_000);
    const logged = debug.mock.calls.filter(([text]) => text.includes('failed'));
    expect(logged).toEqual([
      ['reconnect: failed (502)', SID],
      ['reconnect: failed (answer)', SID],
    ]);
  });

  it('is dropped when the old connection recovers before it was closed', async () => {
    const test = await build();
    const config = deferred<{ enabled: true; iceServers: typeof SERVERS }>();
    service.rtcConfig.mockReturnValueOnce(config.promise);
    report('disconnected');
    await wait(2_500);
    report('connected');
    expect(test.isReconnecting()).toBe(false);
    config.resolve({ enabled: true, iceServers: SERVERS });
    await wait(30_000);
    expect(engine.replaceConnection).not.toHaveBeenCalled();
    expectNothingEnded(test);
  });
});

describe('the diagnostics', () => {
  const reconnects = () => getLastCallStats()?.reconnectsMs;

  it('count each reconnect from its loss', async () => {
    await build();
    report('disconnected');
    await wait(2_500);
    expect(reconnects()).toBeUndefined();
    report('connected');
    await wait(10_000);
    network(CELLULAR, WIFI);
    await wait(1_500);
    report('connected');
    await flush();
    expect(reconnects()).toEqual([2_500, 1_500]);
  });

  it('count a loss with more than one attempt once', async () => {
    await build();
    service.rtcOffer.mockRejectedValueOnce(httpError(502));
    report('failed');
    await wait(3_000);
    report('connected');
    await flush();
    expect(offers()).toHaveLength(2);
    expect(reconnects()).toEqual([3_000]);
  });

  it('leave out a disconnection that was forgiven and a reconnect that failed', async () => {
    const test = await build();
    report('disconnected');
    await wait(1_000);
    report('connected');
    await wait(1_000);
    report('failed');
    await wait(LIMIT);
    expectEndedOnce(test);
    expect(getLastCallStats()).toBeNull();
  });

  it('record nothing in production', async () => {
    mockIsDev = false;
    const test = await build();
    report('failed');
    await wait(1_000);
    report('connected');
    await flush();
    expect(test.isReconnecting()).toBe(false);
    mockIsDev = true;
    expect(getLastCallStats()).toBeNull();
  });
});

describe('the limit of 20 seconds', () => {
  const never = () => new Promise<never>(() => {});
  it.each<[string, () => void]>([
    ['offline all along', () => network(NONE, WIFI)],
    [
      'the servers pending',
      () => {
        service.rtcConfig.mockImplementation(never);
        report('failed');
      },
    ],
    [
      'the new connection pending',
      () => {
        engine.replaceConnection.mockImplementation(never);
        report('failed');
      },
    ],
    [
      'the offer pending',
      () => {
        service.rtcOffer.mockImplementation(never);
        report('failed');
      },
    ],
    ['answered but never connected', () => report('failed')],
    [
      'between attempts',
      () => {
        service.rtcOffer.mockRejectedValue(httpError(502));
        report('failed');
      },
    ],
    ['from the disconnection', () => report('disconnected')],
  ])('%s', async (_name, lose) => {
    const test = await build();
    lose();
    await wait(LIMIT - 1);
    expectNothingEnded(test);
    await wait(1);
    expectEndedOnce(test);
    const requests = steps.length;
    await wait(60_000);
    network(CELLULAR, WIFI);
    report('failed');
    await wait(1_000);
    expect(steps).toHaveLength(requests);
    expectEndedOnce(test);
  });

  it.each<[string, () => void, () => void]>([
    ['the 2 seconds', () => report('disconnected'), () => jest.advanceTimersByTime(2_000)],
    ['the network', () => network(NONE, WIFI), () => network(CELLULAR, NONE)],
    ['a failure', () => report('disconnected'), () => report('failed')],
    [
      'the wait between attempts',
      () => {
        service.rtcConfig.mockRejectedValueOnce(new Error('timeout'));
        report('failed');
      },
      () => jest.advanceTimersByTime(1_000),
    ],
  ])('starts no attempt when the clock jumped past it: %s', async (_name, lose, wake) => {
    const test = await build();
    lose();
    await flush();
    const before = service.rtcConfig.mock.calls.length;
    jest.setSystemTime(Date.now() + LIMIT + 5_000);
    wake();
    await flush();
    expect(service.rtcConfig).toHaveBeenCalledTimes(before);
    expect(offers()).toHaveLength(0);
    expectEndedOnce(test);
  });

  it('closes no connection when the servers arrive past it', async () => {
    const test = await build();
    const config = deferred<{ enabled: true; iceServers: typeof SERVERS }>();
    service.rtcConfig.mockReturnValueOnce(config.promise);
    report('failed');
    jest.setSystemTime(Date.now() + LIMIT);
    config.resolve({ enabled: true, iceServers: SERVERS });
    await flush();
    expect(engine.replaceConnection).not.toHaveBeenCalled();
    expectEndedOnce(test);
  });

  it('ends the call when the new connection only completes past it', async () => {
    const test = await build();
    report('failed');
    await flush();
    jest.setSystemTime(Date.now() + LIMIT);
    report('connected');
    await flush();
    expectEndedOnce(test);
  });

  it('ends the call when the answer is only applied past it', async () => {
    const test = await build();
    const applying = deferred();
    engine.applyAnswer.mockReturnValueOnce(applying.promise);
    report('failed');
    await flush();
    report('connected');
    jest.setSystemTime(Date.now() + LIMIT);
    applying.resolve();
    await flush();
    expect(test.on.onAnswered).not.toHaveBeenCalled();
    expectEndedOnce(test);
  });

  it('keeps an old connection that recovered during the 2 seconds, however late', async () => {
    const test = await build();
    report('disconnected');
    jest.setSystemTime(Date.now() + LIMIT);
    report('connected');
    await wait(30_000);
    expectNothingEnded(test);
    expect(steps).toEqual([]);
  });

  it('starts again with a loss after a success', async () => {
    const test = await build();
    report('failed');
    await wait(3_000);
    report('connected');
    await wait(10_000);
    const lostAt = Date.now();
    report('failed');
    await flush();
    expect(offers()[1][4]).toBe(lostAt + LIMIT);
    expect(test.isReconnecting()).toBe(true);
    await wait(LIMIT - 1);
    expectNothingEnded(test);
    await wait(1);
    expectEndedOnce(test);
  });
});

describe('final errors', () => {
  it('closes without ending the call on a 409 of the offer', async () => {
    const test = await build();
    service.rtcOffer.mockRejectedValueOnce(httpError(409));
    report('failed');
    await wait(30_000);
    expect(test.on.closeEnded).toHaveBeenCalledTimes(1);
    expect(test.on.endCall).not.toHaveBeenCalled();
    expect(notices()).toEqual([]);
    expectStopped(test);
  });

  it.each<[string, () => void]>([
    ...[404, 422, 500].map((status): [string, () => void] => [
      `a ${status} of the offer`,
      () => service.rtcOffer.mockRejectedValueOnce(httpError(status)),
    ]),
    ['a 500 of the servers', () => service.rtcConfig.mockRejectedValueOnce(httpError(500))],
    ['a 409 of the servers', () => service.rtcConfig.mockRejectedValueOnce(httpError(409))],
    ['no converter', () => service.rtcConfig.mockResolvedValueOnce({ enabled: false })],
  ])('ends the call on %s', async (_name, fail) => {
    const test = await build();
    fail();
    report('failed');
    await flush();
    expectEndedOnce(test);
    await wait(30_000);
    expect(service.rtcConfig).toHaveBeenCalledTimes(1);
    expectEndedOnce(test);
  });
});

describe('when the call is over', () => {
  const ends: [string, (test: Test) => void][] = [
    ['released', () => report('released')],
    ['removed', ({ store }) => store.dispatch(removeCall(SID))],
    ['logout', ({ store }) => store.dispatch({ type: 'auth/logout' })],
    ['stopped', () => stopWatchingWzzCall()],
    ['another session', () => void callEngine.whatsapp.createOffer(SERVERS)],
  ];
  // Each opens one request and returns how to settle it, well or badly.
  type Settle = (isGood: boolean) => void;
  const settler =
    <T>({ resolve, reject }: ReturnType<typeof deferred<T>>, value: T): Settle =>
    isGood =>
      isGood ? resolve(value) : reject(httpError(500));
  const moments: [string, () => Settle][] = [
    [
      'the servers',
      () => {
        const open = deferred<{ enabled: true; iceServers: typeof SERVERS }>();
        service.rtcConfig.mockReturnValueOnce(open.promise);
        report('failed');
        return settler(open, { enabled: true as const, iceServers: SERVERS });
      },
    ],
    [
      'the new connection',
      () => {
        const open = deferred<string>();
        engine.replaceConnection.mockReturnValueOnce(open.promise);
        report('failed');
        return settler(open, 'v=0 late');
      },
    ],
    [
      'the offer',
      () => {
        const open = deferred<string>();
        service.rtcOffer.mockReturnValueOnce(open.promise);
        report('failed');
        return settler(open, 'late answer');
      },
    ],
    [
      'the answer',
      () => {
        const open = deferred();
        engine.applyAnswer.mockReturnValueOnce(open.promise);
        report('failed');
        return settler(open, undefined);
      },
    ],
    [
      'the connection',
      () => {
        report('failed');
        return () => {};
      },
    ],
    [
      'the next attempt',
      () => {
        service.rtcOffer.mockRejectedValueOnce(httpError(502));
        report('failed');
        return () => {};
      },
    ],
    [
      'the 2 seconds',
      () => {
        report('disconnected');
        return () => {};
      },
    ],
    [
      'the network',
      () => {
        network(NONE, WIFI);
        return () => {};
      },
    ],
  ];
  const table = moments.flatMap(([moment, open]) =>
    ends.flatMap(([name, end]) =>
      [true, false].map(
        isGood => [name, moment, isGood ? 'success' : 'failure', open, end, isGood] as const,
      ),
    ),
  );

  it.each(table)('%s while waiting for %s (%s)', async (_e, _m, _r, open, end, isGood) => {
    const test = await build();
    const settle = open();
    await flush();
    const before = {
      config: service.rtcConfig.mock.calls.length,
      offers: offers().length,
      replaced: engine.replaceConnection.mock.calls.length,
      applied: engine.applyAnswer.mock.calls.length,
      answered: test.on.onAnswered.mock.calls.length,
    };
    end(test);
    settle(isGood);
    await wait(LIMIT + 1_000);
    expect({
      config: service.rtcConfig.mock.calls.length,
      offers: offers().length,
      replaced: engine.replaceConnection.mock.calls.length,
      applied: engine.applyAnswer.mock.calls.length,
      answered: test.on.onAnswered.mock.calls.length,
    }).toEqual(before);
    expectNothingEnded(test);
    expectStopped(test);
  });

  it('makes the offer no longer repeatable', async () => {
    const test = await build();
    service.rtcOffer.mockReturnValueOnce(new Promise(() => {}));
    report('failed');
    await flush();
    test.store.dispatch(removeCall(SID));
    expect(offers()[0][5]!()).toBe(false);
  });

  it('starts nothing on a later event of a call that is gone', async () => {
    const test = await build();
    test.store.dispatch(removeCall(SID));
    network(CELLULAR, WIFI);
    await flush();
    expect(steps).toEqual([]);
    expectStopped(test);
  });

  it('replaces the watch of an earlier call', async () => {
    const test = await build();
    report('failed');
    await flush();
    const old = { report, network };
    test.watch();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(test.isReconnecting()).toBe(false);
    old.report('failed');
    old.network(CELLULAR, WIFI);
    await wait(1_000);
    expect(offers()).toHaveLength(1);
  });
});

describe('audio choices', () => {
  const loseSpeaker = async (test: Test) => {
    setRoute(test, 'speaker');
    report('failed');
    await flush();
    setRoute(test, 'earpiece');
    await wait(400);
  };

  it('come back after a success', async () => {
    const test = await build();
    test.store.dispatch(setMuted(true));
    test.store.dispatch(setOnHold(true));
    setRoute(test, 'speaker');
    report('failed');
    await flush();
    expect(engine.setMuted).not.toHaveBeenCalled();
    report('connected');
    await flush();
    expect(engine.setMuted).toHaveBeenCalledWith(true);
    expect(engine.setHold).toHaveBeenCalledWith(true);
    expect(engine.setSpeaker).toHaveBeenCalledWith(true);
  });

  it('include a speaker that the phone left', async () => {
    const test = await build();
    await loseSpeaker(test);
    report('connected');
    await flush();
    expect(engine.setSpeaker).toHaveBeenCalledWith(true);
  });

  it('include a speaker that the phone left in an earlier attempt', async () => {
    const test = await build();
    service.rtcOffer.mockRejectedValueOnce(httpError(502));
    await loseSpeaker(test);
    await wait(1_000);
    expect(offers()).toHaveLength(2);
    report('connected');
    await flush();
    expect(engine.setSpeaker).toHaveBeenCalledWith(true);
  });

  it('leave off a speaker that the user turned off meanwhile', async () => {
    const test = await build();
    setRoute(test, 'speaker');
    report('failed');
    await flush();
    await callEngine.setSpeaker(false);
    setRoute(test, 'earpiece');
    await wait(400);
    report('connected');
    await flush();
    expect(engine.setSpeaker.mock.calls).toEqual([[false]]);
  });

  it('include a speaker that the user turned on while offline', async () => {
    const test = await build();
    network(NONE, WIFI);
    await callEngine.setSpeaker(true);
    // The phone tells the new route a while later.
    await wait(400);
    setRoute(test, 'speaker');
    await wait(400);
    network(WIFI, NONE);
    await flush();
    setRoute(test, 'earpiece');
    await wait(400);
    engine.setSpeaker.mockClear();
    report('connected');
    await flush();
    expect(engine.setSpeaker).toHaveBeenCalledWith(true);
  });

  it('include a speaker turned on in an attempt that another one followed', async () => {
    const test = await build();
    service.rtcOffer.mockReturnValueOnce(new Promise(() => {}));
    network(CELLULAR, WIFI);
    await flush();
    await callEngine.setAudioRoute('speaker');
    setRoute(test, 'speaker');
    network(WIFI, CELLULAR);
    await flush();
    setRoute(test, 'earpiece');
    engine.setSpeaker.mockClear();
    report('connected');
    await flush();
    expect(engine.setSpeaker).toHaveBeenCalledWith(true);
  });

  it('include a speaker that the store never saw on, asked for on a closed connection', async () => {
    const test = await build();
    network(NONE, WIFI);
    await callEngine.setSpeaker(true);
    network(WIFI, NONE);
    await flush();
    engine.setSpeaker.mockClear();
    report('connected');
    await flush();
    expect(engine.setSpeaker.mock.calls).toEqual([[true]]);
    expect(test.isReconnecting()).toBe(false);
  });

  it('do not ask again for a speaker asked for on the new connection', async () => {
    await build();
    report('failed');
    await flush();
    await callEngine.setSpeaker(true);
    report('connected');
    await flush();
    expect(engine.setSpeaker.mock.calls).toEqual([[true]]);
  });

  describe('when the store has not shown the last request yet', () => {
    const OFF: [string, () => Promise<void>][] = [
      ['speaker off', () => callEngine.setSpeaker(false)],
      ['bluetooth', () => callEngine.setAudioRoute('bluetooth')],
    ];

    it.each(OFF)('leave the speaker off: %s while reconnecting', async (_name, choose) => {
      const test = await build();
      setRoute(test, 'speaker');
      report('failed');
      await wait(3_000);
      await choose();
      engine.setSpeaker.mockClear();
      report('connected');
      await flush();
      expect(test.isReconnecting()).toBe(false);
      expect(engine.setSpeaker).not.toHaveBeenCalled();
      expect(engine.setMuted).toHaveBeenCalledWith(false);
    });

    it.each(OFF)('leave the speaker off: %s just before the loss', async (_name, choose) => {
      const test = await build();
      setRoute(test, 'speaker');
      await choose();
      engine.setSpeaker.mockClear();
      await wait(100);
      report('failed');
      await flush();
      setRoute(test, 'earpiece');
      await wait(400);
      report('connected');
      await flush();
      expect(engine.setSpeaker).not.toHaveBeenCalled();
    });

    it('leave the speaker off even when the store only learns of it later', async () => {
      const test = await build();
      setRoute(test, 'speaker');
      await callEngine.setSpeaker(false);
      engine.setSpeaker.mockClear();
      await wait(100);
      report('failed');
      await flush();
      report('connected');
      await flush();
      expect(engine.setSpeaker).not.toHaveBeenCalled();
    });

    it('include a speaker turned on just before the loss', async () => {
      const test = await build();
      await callEngine.setSpeaker(true);
      engine.setSpeaker.mockClear();
      await wait(100);
      report('failed');
      await flush();
      setRoute(test, 'earpiece');
      await wait(400);
      report('connected');
      await flush();
      expect(engine.setSpeaker.mock.calls).toEqual([[true]]);
    });

    it('ignore a route asked for in an earlier call', async () => {
      await build();
      await callEngine.setSpeaker(false);
      const test = await build();
      setRoute(test, 'speaker');
      engine.setSpeaker.mockClear();
      report('failed');
      await flush();
      report('connected');
      await flush();
      expect(engine.setSpeaker.mock.calls).toEqual([[true]]);
    });

    it('believe the store over an older request', async () => {
      const test = await build();
      await callEngine.setSpeaker(false);
      await wait(1_500);
      // Picked in the system's screen.
      setRoute(test, 'speaker');
      engine.setSpeaker.mockClear();
      report('failed');
      await flush();
      setRoute(test, 'earpiece');
      await wait(400);
      report('connected');
      await flush();
      expect(engine.setSpeaker.mock.calls).toEqual([[true]]);
    });
  });

  it('follow the last route that the user asked for', async () => {
    const test = await build();
    report('failed');
    await flush();
    await callEngine.setSpeaker(true);
    setRoute(test, 'speaker');
    await wait(400);
    await callEngine.setAudioRoute('bluetooth');
    setRoute(test, 'bluetooth');
    engine.setSpeaker.mockClear();
    report('connected');
    await flush();
    expect(engine.setSpeaker).not.toHaveBeenCalled();
  });

  it('leave off a speaker that the user asked for and then left outside the app', async () => {
    const test = await build();
    const stop = followSpeaker(test.getState);
    await callEngine.setSpeaker(true);
    setRoute(test, 'speaker');
    await wait(200);
    setRoute(test, 'earpiece');
    await wait(200);
    setRoute(test, 'bluetooth');
    expect(stop()).toBe(false);
  });

  it('keep the first result of a stopped follower', async () => {
    const test = await build();
    setRoute(test, 'speaker');
    const stop = followSpeaker(test.getState);
    setRoute(test, 'earpiece');
    await wait(200);
    expect(stop()).toBe(true);
    // Later changes are not of the time it followed.
    setRoute(test, 'bluetooth');
    expect(stop()).toBe(true);
  });

  it('are not touched when the call ended', async () => {
    const test = await build();
    await loseSpeaker(test);
    report('released');
    await flush();
    expect(engine.setSpeaker).not.toHaveBeenCalled();
    expect(engine.setMuted).not.toHaveBeenCalled();
  });

  it('follows a second change of route as the choice of the user', async () => {
    const test = await build();
    setRoute(test, 'speaker');
    const stop = followSpeaker(test.getState);
    setRoute(test, 'earpiece');
    await wait(200);
    setRoute(test, 'bluetooth');
    expect(stop()).toBe(false);
  });
});
