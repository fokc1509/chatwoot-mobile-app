import { configureStore } from '@reduxjs/toolkit';

import type { AppDispatch } from '@/store';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import { cancelJoin, trackJoin } from '@/services/voice/pendingJoins';
import { setWebrtcConnectedHandler, webrtcEngine } from '@/services/voice/webrtcEngine';
import { showToast as toast } from '@/utils/toastUtils';

import callReducer, { addCall, clearLocalCall, removeCall } from '../callSlice';
import { callActions } from '../callActions';
import { arqosCallActions } from '../arqosCallActions';
import { CallService } from '../callService';

jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: {
    preAccept: jest.fn(),
    accept: jest.fn(),
    pass: jest.fn(),
    terminate: jest.fn(),
    callState: jest.fn(),
  },
}));
jest.mock('@/services/voice/webrtcEngine', () => ({
  setWebrtcConnectedHandler: jest.fn(),
  webrtcEngine: {
    createAnswer: jest.fn(),
    hangup: jest.fn(),
    setMuted: jest.fn(async () => {}),
    setSpeaker: jest.fn(async () => {}),
    setHold: jest.fn(async () => {}),
    hasConnectionFailed: jest.fn(),
  },
}));
// Any call into upstream's service is a failure of the delegation.
jest.mock('../callService', () => ({
  CallService: {
    acceptWhatsappCall: jest.fn(),
    getWhatsappCall: jest.fn(),
    getRingingCalls: jest.fn(),
    joinConference: jest.fn(),
    leaveConference: jest.fn(),
    rejectWhatsappCall: jest.fn(),
    terminateWhatsappCall: jest.fn(),
  },
}));

const SID = 'wacid.1';
const service = ArqosCallService as jest.Mocked<typeof ArqosCallService>;
const showToast = toast as jest.MockedFunction<typeof toast>;
const engine = webrtcEngine as jest.Mocked<typeof webrtcEngine>;

let steps: string[] = [];
let connect: () => void = () => {};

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
const httpError = (status: number, data?: unknown) => ({ response: { status, data } });

const build = (ringExpiresAt = Date.now() + 15_000) => {
  const store = configureStore({
    reducer: {
      calls: callReducer,
      auth: (state = { user: { id: 1, account_id: 1, accounts: [] } }) => state,
    },
  });
  store.dispatch(
    addCall({
      callSid: SID,
      backend: 'arqos',
      provider: 'whatsapp',
      callDirection: 'inbound',
      inboxId: 7,
      accountId: 3,
      conversationDisplayId: 42,
      sdpOffer: 'v=0 offer',
      ringExpiresAt,
    }),
  );
  const run = store.dispatch as unknown as AppDispatch;
  const calls = () => store.getState().calls;
  // Through upstream's thunk, tracked as the native bridge does.
  const answer = () => trackJoin(SID, run(callActions.joinCall(SID)).unwrap());
  return { store, run, calls, answer };
};

const expectClean = (calls: ReturnType<ReturnType<typeof build>['calls']>) => {
  expect(calls.calls).toEqual([]);
  expect(calls.isJoining).toBe(false);
  expect(calls.localCallSid).toBeNull();
  expect(engine.hangup).toHaveBeenCalled();
};

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate'] });
  jest.clearAllMocks();
  steps = [];
  connect = () => {};
  const step = (name: string) => async () => {
    steps.push(name);
  };
  service.preAccept.mockReset().mockImplementation(step('preAccept'));
  service.accept.mockReset().mockImplementation(step('accept'));
  service.pass.mockReset().mockImplementation(step('pass'));
  service.terminate.mockReset().mockImplementation(step('terminate'));
  service.callState.mockReset().mockResolvedValue({});
  engine.hangup.mockReset().mockImplementation(step('hangup'));
  engine.hasConnectionFailed.mockReset().mockReturnValue(false);
  engine.createAnswer.mockReset().mockImplementation(async () => {
    steps.push('createAnswer');
    return 'v=0 answer';
  });
  (setWebrtcConnectedHandler as jest.Mock).mockImplementation((handler: (() => void) | null) => {
    connect = handler ?? (() => {});
  });
});

afterEach(() => {
  jest.useRealTimers();
  Object.values(CallService).forEach(request => expect(request).not.toHaveBeenCalled());
});

describe('answering', () => {
  it('claims the call, activates it and confirms once when the audio connects', async () => {
    const { calls, answer } = build();
    await expect(answer()).resolves.toEqual({ status: 'joined' });
    expect(calls().calls[0].isActive).toBe(true);
    expect(calls().localCallSid).toBe(SID);
    expect(calls().isJoining).toBe(false);
    expect(steps).toEqual(['createAnswer', 'preAccept']);
    expect(engine.createAnswer).toHaveBeenCalledWith('v=0 offer', undefined);
    expect(service.preAccept).toHaveBeenCalledWith(7, SID, 'v=0 answer', 3);

    connect();
    connect();
    await flush();
    expect(service.accept.mock.calls).toEqual([[7, SID, 3]]);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('is not active before the server accepts the claim', async () => {
    const claim = deferred();
    service.preAccept.mockReturnValueOnce(claim.promise);
    const { calls, answer } = build();
    const joining = answer();
    await flush();
    expect(calls().calls[0].isActive).toBe(false);
    expect(calls().joiningCallSid).toBe(SID);
    claim.resolve();
    await joining;
    expect(calls().calls[0].isActive).toBe(true);
  });

  it('waits for the claim when the audio connects before its response', async () => {
    const claim = deferred();
    service.preAccept.mockReturnValueOnce(claim.promise);
    const { answer } = build();
    const joining = answer();
    await flush();
    connect();
    expect(service.accept).not.toHaveBeenCalled();
    claim.resolve();
    await joining;
    expect(service.accept).toHaveBeenCalledTimes(1);
  });

  it('keeps the call when the confirmation fails', async () => {
    service.accept.mockRejectedValueOnce(httpError(500));
    const { calls, answer } = build();
    await answer();
    connect();
    await flush();
    expect(calls().calls[0].isActive).toBe(true);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('does not confirm a call whose session was replaced by a newer one', async () => {
    const { answer } = build();
    await answer();
    const { callEngine } = jest.requireActual('@/services/voice/callEngine');
    await callEngine.whatsapp.createAnswer('v=0 other');
    connect();
    await flush();
    expect(service.accept).not.toHaveBeenCalled();
  });

  it('does not answer twice', async () => {
    const claim = deferred();
    service.preAccept.mockReturnValueOnce(claim.promise);
    const { run, answer } = build();
    const joining = answer();
    await expect(run(callActions.joinCall(SID)).unwrap()).resolves.toEqual({ status: 'locked' });
    claim.resolve();
    await joining;
    expect(engine.createAnswer).toHaveBeenCalledTimes(1);
  });
});

describe('answer failures', () => {
  it.each([409, 404])('drops the call with a notice when the claim gets a %s', async status => {
    service.preAccept.mockRejectedValueOnce(httpError(status));
    const { calls, answer } = build();
    await expect(answer()).resolves.toEqual({ status: 'answered_elsewhere' });
    expectClean(calls());
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith({ message: 'CONVERSATION.CALLS.ARQOS.GONE' });
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it('tells the user when the permission is refused', async () => {
    service.preAccept.mockRejectedValueOnce(
      httpError(401, { error: 'You are not authorized to do this action' }),
    );
    const { calls, answer } = build();
    await answer();
    expectClean(calls());
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith({ message: 'ERRORS.NOT_ALLOWED' });
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it('stays silent for a lost session', async () => {
    service.preAccept.mockRejectedValueOnce(httpError(401, { errors: ['Sign in first'] }));
    const { calls, answer } = build();
    await answer();
    expectClean(calls());
    expect(showToast).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it('does not end on the server a call whose claim failed', async () => {
    service.preAccept.mockRejectedValueOnce(httpError(500));
    const { calls, answer } = build();
    await answer();
    expectClean(calls());
    expect(showToast).toHaveBeenCalledWith({ message: 'CONVERSATION.CALLS.ARQOS.CONNECT_FAILED' });
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it('passes the call on when the audio cannot be prepared', async () => {
    engine.createAnswer.mockRejectedValueOnce(new Error('bad offer'));
    const { calls, answer } = build();
    await expect(answer()).resolves.toEqual({ status: 'already_ended' });
    expectClean(calls());
    expect(service.preAccept).not.toHaveBeenCalled();
    expect(service.pass).toHaveBeenCalledWith(7, SID, 3);
    expect(service.terminate).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith({ message: 'CONVERSATION.CALLS.ARQOS.CONNECT_FAILED' });
  });

  it('ends a claimed call whose audio had already failed when the claim returned', async () => {
    engine.hasConnectionFailed.mockReturnValueOnce(true);
    const { calls, answer } = build();
    await answer();
    expectClean(calls());
    expect(service.terminate).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith({ message: 'CONVERSATION.CALLS.ARQOS.CONNECT_FAILED' });
  });

  it('hands a denied microphone to the caller and leaves the turn to the server', async () => {
    const denied = new Error('Microphone permission denied');
    denied.name = 'MicrophoneDeniedError';
    engine.createAnswer.mockRejectedValueOnce(denied);
    const { calls, answer } = build();
    await expect(answer()).rejects.toMatchObject({ name: 'MicrophoneDeniedError' });
    expect(calls().isJoining).toBe(false);
    expect(calls().localCallSid).toBeNull();
    expect(service.terminate).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('a call that ends while it is being answered', () => {
  it('never claims a call removed while the answer was created', async () => {
    const sdp = deferred<string>();
    engine.createAnswer.mockReturnValueOnce(sdp.promise);
    const { store, calls, answer } = build();
    const joining = answer();
    await flush();
    store.dispatch(removeCall(SID));
    sdp.resolve('v=0 answer');
    await expect(joining).resolves.toEqual({ status: 'already_ended' });
    expectClean(calls());
    expect(service.preAccept).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('keeps a call the user gave up on, so that upstream can pass it', async () => {
    const sdp = deferred<string>();
    engine.createAnswer.mockReturnValueOnce(sdp.promise);
    const { run, calls, answer } = build();
    const joining = answer();
    await flush();
    cancelJoin(SID);
    sdp.reject(new Error('Superseded by a newer call'));
    await expect(joining).resolves.toEqual({ status: 'already_ended' });
    expect(service.preAccept).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    await run(callActions.rejectIncomingCall(SID)).unwrap();
    expect(service.pass).toHaveBeenCalledTimes(1);
    expectClean(calls());
  });

  it.each([
    ['removed', (store: ReturnType<typeof build>['store']) => store.dispatch(removeCall(SID))],
    ['cancelled', () => cancelJoin(SID)],
  ])('ends on the server a claimed call that was %s meanwhile', async (_, interrupt) => {
    const claim = deferred();
    service.preAccept.mockReturnValueOnce(claim.promise);
    const { store, calls, answer } = build();
    const joining = answer();
    await flush();
    connect();
    interrupt(store);
    claim.resolve();
    await expect(joining).resolves.toEqual({ status: 'already_ended' });
    expectClean(calls());
    expect(service.terminate).toHaveBeenCalledTimes(1);
    expect(service.accept).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('expire', () => {
  it('removes a call whose time passed without asking the server', async () => {
    const { run, calls } = build(Date.now() - 1);
    await run(arqosCallActions.expire(SID));
    expect(calls().calls).toEqual([]);
    expect(calls().dismissedCallSids).toEqual([]);
    expect(steps).toEqual([]);
  });

  it('keeps a call whose deadline moved ahead', async () => {
    const { run, calls } = build();
    await run(arqosCallActions.expire(SID));
    expect(calls().calls).toHaveLength(1);
  });

  it('keeps a call from the tap on, and that answer proceeds', async () => {
    const { run, calls, answer } = build(Date.now() - 1);
    const joining = answer();
    await run(arqosCallActions.expire(SID));
    expect(calls().calls).toHaveLength(1);
    await expect(joining).resolves.toEqual({ status: 'joined' });
    await run(arqosCallActions.expire(SID));
    expect(calls().calls[0].isActive).toBe(true);
  });

  it('opens no audio for a tap that comes after the removal', async () => {
    const { run, calls, answer } = build(Date.now() - 1);
    await run(arqosCallActions.expire(SID));
    await expect(answer()).resolves.toEqual({ status: 'already_ended' });
    expect(engine.createAnswer).not.toHaveBeenCalled();
    expect(calls().localCallSid).toBeNull();
  });
});

describe('pass and end', () => {
  it.each([[undefined], [httpError(500)]])('passes and removes the call (error: %p)', async err => {
    if (err) service.pass.mockRejectedValueOnce(err);
    const { run, calls } = build();
    await run(callActions.rejectIncomingCall(SID)).unwrap();
    expect(service.pass).toHaveBeenCalledWith(7, SID, 3);
    expect(calls().calls).toEqual([]);
    // The pending list may still carry the call for a moment.
    expect(calls().dismissedCallSids).toEqual([SID]);
    expect(engine.hangup).not.toHaveBeenCalled();
  });

  it.each([[undefined], [httpError(500)]])('ends the active call (error: %p)', async err => {
    const { run, calls, answer } = build();
    await answer();
    if (err) service.terminate.mockRejectedValueOnce(err);
    await run(callActions.endCall()).unwrap();
    expectClean(calls());
    expect(service.terminate.mock.calls).toEqual([[7, SID, 3]]);
    await run(callActions.endCall()).unwrap();
    expect(service.terminate).toHaveBeenCalledTimes(1);
  });

  it('releases the audio without waiting for the server', async () => {
    const { run, calls, answer } = build();
    await answer();
    const request = deferred();
    service.terminate.mockReturnValueOnce(request.promise);
    const ending = run(arqosCallActions.end());
    await flush();
    expectClean(calls());
    request.resolve();
    await ending;
  });

  it('ignores an end for a call other than the active one', async () => {
    const { run, calls, answer } = build();
    await answer();
    await run(arqosCallActions.end('another'));
    expect(calls().calls).toHaveLength(1);
    expect(service.terminate).not.toHaveBeenCalled();
  });
});

describe('a claim without a response', () => {
  const noResponse = Object.assign(new Error('timeout of 10000ms exceeded'), {
    code: 'ECONNABORTED',
  });
  const MINE = { call_sid: SID, call_status: 'in-progress', call_agent_id: 1 };
  const wait = async (ms: number) => {
    jest.advanceTimersByTime(ms);
    await flush();
  };
  beforeEach(() => service.preAccept.mockRejectedValueOnce(noResponse));

  it('drops the call with a notice, and ends it when the server gave it to this user', async () => {
    const lookup = deferred<typeof MINE>();
    service.callState.mockReturnValueOnce(lookup.promise);
    const { calls, answer } = build();
    // Resolves with the lookup still open, so another call can be answered.
    await expect(answer()).resolves.toEqual({ status: 'already_ended' });
    expectClean(calls());
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith({ message: 'CONVERSATION.CALLS.ARQOS.CONNECT_FAILED' });
    expect(service.callState).toHaveBeenCalledWith(42, 3);
    expect(service.terminate).not.toHaveBeenCalled();
    lookup.resolve(MINE);
    await flush();
    expect(service.terminate.mock.calls).toEqual([[7, SID, 3]]);
    await wait(10_000);
    expect(service.callState).toHaveBeenCalledTimes(1);
    expect(service.pass).not.toHaveBeenCalled();
  });

  it.each([
    ['answered by someone else', { ...MINE, call_agent_id: 2 }],
    ['another call', { ...MINE, call_sid: 'wacid.2' }],
    ['over', { ...MINE, call_status: 'completed' }],
    ['without call data', {}],
  ])('sends nothing when the conversation shows a call %s', async (_, state) => {
    service.callState.mockResolvedValue(state);
    await build().answer();
    await wait(3_000);
    await wait(3_000);
    expect(service.callState).toHaveBeenCalledTimes(1);
    expect(service.terminate).not.toHaveBeenCalled();
    expect(service.pass).not.toHaveBeenCalled();
  });

  it.each([null, 'app:other'])('ignores the device of a ZuckZap call: %s', async device => {
    service.callState.mockResolvedValue({ ...MINE, call_device_id: device });
    await build().answer();
    await flush();
    expect(service.terminate.mock.calls).toEqual([[7, SID, 3]]);
  });

  it('looks again while the call still rings here: the claim may arrive late', async () => {
    service.callState
      .mockResolvedValueOnce({ ...MINE, call_status: 'ringing' })
      .mockResolvedValueOnce(MINE);
    await build().answer();
    await wait(2_999);
    expect(service.callState).toHaveBeenCalledTimes(1);
    await wait(1);
    expect(service.terminate).toHaveBeenCalledTimes(1);
  });

  it('gives up after three failed lookups', async () => {
    service.callState.mockRejectedValue(noResponse);
    await build().answer();
    for (let i = 0; i < 4; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await wait(3_000);
    }
    expect(service.callState).toHaveBeenCalledTimes(3);
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it.each([
    [502, 1],
    [503, 1],
    [504, 1],
    [520, 1],
    [524, 1],
    [530, 1],
    [500, 0],
  ])('after a %i makes %i lookups', async (status, lookups) => {
    service.preAccept.mockReset().mockRejectedValueOnce(httpError(status));
    service.callState.mockResolvedValue(MINE);
    const { calls, answer } = build();
    await answer();
    await flush();
    expectClean(calls());
    expect(service.callState).toHaveBeenCalledTimes(lookups);
    expect(service.terminate).toHaveBeenCalledTimes(lookups);
    expect(showToast.mock.calls).toEqual([
      [{ message: 'CONVERSATION.CALLS.ARQOS.CONNECT_FAILED' }],
    ]);
  });

  it('makes the same lookup, without a notice or a pass, when the user had given up', async () => {
    const claim = deferred();
    service.preAccept.mockReset().mockReturnValueOnce(claim.promise);
    service.callState.mockResolvedValue(MINE);
    const { run, calls, answer } = build();
    const joining = answer();
    await flush();
    cancelJoin(SID);
    claim.reject(noResponse);
    await joining;
    // What upstream does once a cancelled join settles.
    await run(callActions.rejectIncomingCall(SID)).unwrap();
    await flush();
    expectClean(calls());
    expect(service.terminate).toHaveBeenCalledTimes(1);
    expect(service.pass).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('sends nothing without a conversation number', async () => {
    const { store, answer } = build();
    store.dispatch(removeCall(SID));
    store.dispatch(
      addCall({
        callSid: SID,
        backend: 'arqos',
        callDirection: 'inbound',
        inboxId: 7,
        sdpOffer: 'v=0 offer',
      }),
    );
    await answer();
    await wait(10_000);
    expect(service.callState).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
  });
});

describe('audio that never connects', () => {
  const NOTICE = { message: 'CONVERSATION.CALLS.ARQOS.CONNECT_FAILED' };

  it('ends the call with a notice 20 seconds after the claim', async () => {
    const { calls, answer } = build();
    await answer();
    jest.advanceTimersByTime(19_999);
    expect(calls().calls).toHaveLength(1);
    jest.advanceTimersByTime(1);
    await flush();
    expectClean(calls());
    expect(showToast.mock.calls).toEqual([[NOTICE]]);
    expect(service.terminate.mock.calls).toEqual([[7, SID, 3]]);
  });

  it.each([
    ['before the claim returns', true],
    ['after it', false],
  ])('leaves a call that connected %s', async (_, early) => {
    const claim = deferred();
    service.preAccept.mockReturnValueOnce(claim.promise);
    const { calls, answer } = build();
    const joining = answer();
    await flush();
    if (early) connect();
    claim.resolve();
    await joining;
    if (!early) connect();
    jest.advanceTimersByTime(60_000);
    await flush();
    expect(calls().calls[0].isActive).toBe(true);
    expect(showToast).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it.each([
    ['ended here', (test: ReturnType<typeof build>) => test.run(callActions.endCall())],
    [
      'ended by the contact',
      async ({ store }: ReturnType<typeof build>) => {
        store.dispatch(removeCall(SID));
        store.dispatch(clearLocalCall(SID));
      },
    ],
  ])('does not touch the next call when the first was %s', async (_, finish) => {
    const test = build();
    await test.answer();
    jest.advanceTimersByTime(15_000);
    await finish(test);
    service.terminate.mockClear();
    test.store.dispatch(
      addCall({
        callSid: 'wacid.2',
        backend: 'arqos',
        provider: 'whatsapp',
        callDirection: 'inbound',
        inboxId: 7,
        sdpOffer: 'v=0 offer',
      }),
    );
    await test.run(callActions.joinCall('wacid.2')).unwrap();
    jest.advanceTimersByTime(19_000);
    await flush();
    expect(test.calls().calls.map(call => call.callSid)).toEqual(['wacid.2']);
    expect(showToast).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it.each([
    ['tells the user when the connection failed before it ever connected', false, [[NOTICE]]],
    ['says nothing when a connected call is lost', true, []],
  ])('%s', async (_, connectedOnce, notices) => {
    const { run, answer } = build();
    await answer();
    if (connectedOnce) connect();
    engine.hasConnectionFailed.mockReturnValue(true);
    // Upstream's lost-connection handler.
    await run(callActions.endCall()).unwrap();
    expect(showToast.mock.calls).toEqual(notices);
  });

  it('says nothing when the user ends a call that is still connecting', async () => {
    const { run, answer } = build();
    await answer();
    await run(callActions.endCall()).unwrap();
    expect(showToast).not.toHaveBeenCalled();
  });
});
