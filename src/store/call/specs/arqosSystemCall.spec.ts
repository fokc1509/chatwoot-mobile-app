import { Platform } from 'react-native';

import type { AppDispatch } from '@/store';
import { store } from '@/store';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosCallState, ArqosPendingCall } from '@/services/voice/arqos/arqosCallTypes';
import type { CallKitActionEvent, SystemCall } from '@/services/voice/chatwootCalls';
import { applyPendingCallAction, attachCallSessionCore } from '@/services/voice/callSessionCore';
import { actionDrainsSettled, pendingJoin } from '@/services/voice/pendingJoins';
import { systemCall } from '@/services/voice/systemCall';
import { setWebrtcConnectedHandler, webrtcEngine } from '@/services/voice/webrtcEngine';
import type { PendingCallAction } from '@/utils/callNotifications';
import { showToast as toast } from '@/utils/toastUtils';

import nativeModule from '../../../../modules/chatwoot-calls/src/ChatwootCallsModule';
import { arqosCallHandlers } from '../arqosCallHandlers';
import { arqosCallSync } from '../arqosCallSync';
import { endedSystemCalls } from '../arqosEndedSystemCalls';
import { arqosSystemCall, isArqosSystemCall } from '../arqosSystemCall';
import { addCall, dismissCall, markCallDismissed, markLocalCall, removeCall } from '../callSlice';
import { CallService } from '../callService';

jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const inbox = { id: 7, callingEnabled: true, whatsappCallingConfig: { provider: 'meta' } };
  const reducer = combineReducers({
    calls,
    auth: (state = { user: { id: 1, account_id: 1, accounts: [] } }) => state,
    inboxes: (
      state = { ids: [7], entities: { 7: inbox } },
      action: { type: string; state?: unknown },
    ) => (action.type === 'test/inboxes' ? action.state : state),
  });
  return {
    store: configureStore({
      reducer: (state: unknown, action: { type: string }) =>
        reducer(action.type === 'test/reset' ? undefined : state, action),
    }),
  };
});
jest.mock('@/utils/subscriptionDeviceId', () => ({
  getSubscriptionDeviceId: jest.fn(async () => 'app:me'),
}));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('react-native-permissions', () => ({ openSettings: jest.fn() }));
jest.mock('react-native-device-info', () => ({ isEmulatorSync: () => false }));
jest.mock('@/services/voice/callerInfo', () => ({
  selectCallerInfo: () => ({ name: 'Ana', phone: '', inboxName: '', avatar: '' }),
}));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: {
    pending: jest.fn(),
    preAccept: jest.fn(),
    accept: jest.fn(),
    pass: jest.fn(),
    terminate: jest.fn(),
    callState: jest.fn(),
  },
}));
jest.mock('@/services/voice/webrtcEngine', () => ({
  setWebrtcConnectedHandler: jest.fn(),
  setWebrtcConnectionLostHandler: jest.fn(),
  setMicrophoneGrantedHandler: jest.fn(),
  webrtcEngine: {
    createAnswer: jest.fn(async () => 'v=0 answer'),
    hangup: jest.fn(async () => {}),
    setMuted: jest.fn(async () => {}),
    setSpeaker: jest.fn(async () => {}),
    setHold: jest.fn(async () => {}),
    ensureAudioRoute: jest.fn(),
    hasConnectionFailed: jest.fn(() => false),
  },
}));
jest.mock('../../../../modules/chatwoot-calls/src/ChatwootCallsModule', () => ({
  __esModule: true,
  default: {
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    getPendingCalls: jest.fn(() => []),
    callKitReady: jest.fn(),
    callKitReportIncoming: jest.fn(async () => 'uuid'),
    callKitEndCall: jest.fn(),
    takePendingCallAction: jest.fn(() => null),
    reportCallState: jest.fn(),
    endRingingCall: jest.fn(),
    rememberCall: jest.fn(),
  },
}));
jest.mock('../callService', () => ({
  CallService: {
    acceptWhatsappCall: jest.fn(async () => ({})),
    getWhatsappCall: jest.fn(async () => ({ sdp_offer: 'v=0 upstream' })),
    getConferenceToken: jest.fn(),
    getRingingCalls: jest.fn(),
    joinConference: jest.fn(),
    leaveConference: jest.fn(),
    rejectWhatsappCall: jest.fn(async () => ({})),
    terminateWhatsappCall: jest.fn(async () => ({})),
  },
}));

const SID = 'wacid.1';
const GONE = { message: 'CONVERSATION.CALLS.ARQOS.GONE' };
const OTHER_ACCOUNT = { message: 'CONVERSATION.CALLS.ARQOS.OTHER_ACCOUNT' };
const service = ArqosCallService as jest.Mocked<typeof ArqosCallService>;
const showToast = toast as jest.MockedFunction<typeof toast>;
const native = nativeModule as unknown as Record<string, jest.Mock>;
const run = store.dispatch as AppDispatch;
const calls = () => store.getState().calls;
const flush = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise(resolve => setImmediate(resolve));
};
const wait = async (ms: number) => {
  jest.advanceTimersByTime(ms);
  await flush();
};

const system = (overrides: Partial<SystemCall> = {}): SystemCall => ({
  uuid: 'uuid',
  callSid: SID,
  provider: 'whatsapp',
  displayName: 'Ana · Vendas',
  callerName: 'Ana',
  handle: '+5511999990000',
  outgoing: false,
  answered: false,
  inboxId: 7,
  accountId: 1,
  backend: 'arqos',
  ringSeconds: 10,
  conversationDisplayId: 42,
  ...overrides,
});
const listed = (overrides: Partial<ArqosPendingCall> = {}): ArqosPendingCall => ({
  call_id: SID,
  sdp: 'v=0 offer',
  from: '+5511999990000',
  conversation_id: 42,
  inbox_id: 7,
  account_id: 1,
  contact_name: 'Ana',
  provider: 'meta',
  direction: 'inbound',
  ring_seconds: 8,
  ...overrides,
});
const action = (
  name: PendingCallAction['action'],
  overrides: Partial<PendingCallAction> = {},
): PendingCallAction => ({
  action: name,
  callSid: SID,
  provider: 'whatsapp',
  inboxId: 7,
  accountId: 1,
  backend: 'arqos',
  ringSeconds: 10,
  conversationDisplayId: 42,
  caller: { name: 'Ana' },
  ...overrides,
});

const openRequests: (() => void)[] = [];
/** Keeps the pending request open until settled. */
const holdPending = () => {
  let resolve!: (calls: ArqosPendingCall[]) => void;
  let reject!: (error: unknown) => void;
  service.pending.mockImplementationOnce(
    () =>
      new Promise((onResolve, onReject) => {
        resolve = onResolve;
        reject = onReject;
        openRequests.push(() => onResolve([]));
      }),
  );
  return {
    resolve: async (items: ArqosPendingCall[]) => {
      resolve(items);
      await flush();
    },
    reject: async (error: unknown = new Error('Network Error')) => {
      reject(error);
      await flush();
    },
  };
};

let detach: () => void = () => {};
/** The app starts with these calls already on the system screen, as the bridge hook does. */
const attachIos = (pending: SystemCall[] = []) => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  native.getPendingCalls.mockReturnValue(pending);
  systemCall.adoptPendingCalls(store);
  detach = systemCall.attach(store);
  const listener = (name: string) =>
    native.addListener.mock.calls.filter(([event]) => event === name).pop()![1];
  return {
    callKit: (event: CallKitActionEvent) => listener('onCallKitAction')(event),
    incoming: (call: SystemCall) => listener('onIncomingCall')(call),
  };
};
const endEvent = (overrides: Partial<SystemCall> = {}): CallKitActionEvent => ({
  ...system(overrides),
  type: 'end',
});
const loadInbox = (provider: string, secondaryProvider?: string) => {
  const secondary = secondaryProvider ? { provider: secondaryProvider, enabled: true } : null;
  const inbox = {
    id: 7,
    callingEnabled: true,
    whatsappCallingConfig: { provider, secondary },
  };
  store.dispatch({ type: 'test/inboxes', state: { ids: [7], entities: { 7: inbox } } });
};
const applyAndroid = (...actions: PendingCallAction[]) => {
  jest.replaceProperty(Platform, 'OS', 'android');
  native.takePendingCallAction.mockImplementation(() => {
    const next = actions.shift();
    return next ? JSON.stringify(next) : null;
  });
  return applyPendingCallAction();
};

/** Only the first end counts: the native module then forgets the call and ignores the others. */
const firstEndReason = () => native.callKitEndCall.mock.calls[0]?.[1];

const expectNothingSent = () => {
  [service.preAccept, service.accept, service.pass, service.terminate].forEach(request =>
    expect(request).not.toHaveBeenCalled(),
  );
};
const expectNoUpstream = () =>
  Object.values(CallService).forEach(request => expect(request).not.toHaveBeenCalled());

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate'] });
  jest.clearAllMocks();
  // The tests use one uuid for all their calls.
  endedSystemCalls.clear();
  store.dispatch({ type: 'test/reset' });
  service.pending.mockReset().mockResolvedValue([]);
  service.preAccept.mockReset().mockResolvedValue(undefined);
  service.pass.mockReset().mockResolvedValue(undefined);
  service.callState.mockReset().mockResolvedValue({});
});
afterEach(async () => {
  // Requests are shared by call: one left open would reach the next test.
  openRequests.splice(0).forEach(close => close());
  detach();
  detach = () => {};
  await flush();
  jest.useRealTimers();
});

describe('isArqosSystemCall', () => {
  const upstreamInbox = { id: 8, channelType: 'Channel::Whatsapp', voiceEnabled: true };
  const is = (overrides: Partial<SystemCall>) =>
    isArqosSystemCall(store.getState(), system({ backend: undefined, ...overrides }));

  it('trusts the push', () => {
    store.dispatch({ type: 'test/inboxes', state: { ids: [], entities: {} } });
    expect(is({ backend: 'arqos' })).toBe(true);
    expect(is({})).toBe(false);
  });

  it('recognizes a call of an older build by its account and missing id', () => {
    expect(is({})).toBe(true);
    expect(is({ accountId: undefined, inboxId: undefined })).toBe(true);
  });

  it.each([
    ['with a numeric id', { callId: 9 }],
    ['of Twilio', { provider: 'twilio' as const }],
    ['made by the user through upstream', { outgoing: true, callId: 9 }],
    ['of another account', { accountId: 2 }],
  ])('leaves to upstream a call %s', (_, overrides) => {
    expect(is(overrides)).toBe(false);
  });

  it('recognizes a call made by the user, which the system reports without the mark', () => {
    expect(is({ outgoing: true })).toBe(true);
  });

  it('leaves to upstream a call that the store knows by its id', () => {
    store.dispatch(addCall({ callSid: SID, callId: 9, callDirection: 'inbound' }));
    expect(is({})).toBe(false);
  });

  it('recognizes a call in a wzz inbox, by its configuration alone', () => {
    loadInbox('wzz');
    expect(is({})).toBe(true);
    expect(is({ inboxId: undefined })).toBe(true);
    expect(is({ callId: 9 })).toBe(false);
  });

  it('recognizes a call in an inbox whose only usable line is the secondary', () => {
    loadInbox('other', 'wzz');
    expect(is({})).toBe(true);
    expect(is({ inboxId: undefined })).toBe(true);
  });

  it('leaves to upstream a call of an upstream inbox next to a Meta one', () => {
    const { inboxes } = store.getState();
    store.dispatch({
      type: 'test/inboxes',
      state: { ids: [7, 8], entities: { ...inboxes.entities, 8: upstreamInbox } },
    });
    expect(is({ inboxId: 8 })).toBe(false);
    expect(is({ inboxId: 7 })).toBe(true);
  });
});

describe('a ringing call reported by the system', () => {
  afterEach(expectNoUpstream);

  it('becomes one call with the system id and a provisional deadline, then the real one', async () => {
    const request = holdPending();
    attachIos([system()]);
    expect(service.pending).toHaveBeenCalledWith(1);
    expect(calls().calls).toEqual([
      expect.objectContaining({
        callSid: SID,
        systemUuid: 'uuid',
        backend: 'arqos',
        conversationDisplayId: 42,
        ringExpiresAt: Date.now() + 10_000,
        caller: { name: 'Ana', phone: '+5511999990000' },
      }),
    ]);
    const requestedAt = Date.now();
    jest.advanceTimersByTime(500);
    await request.resolve([listed()]);
    expect(calls().calls).toEqual([
      expect.objectContaining({
        systemUuid: 'uuid',
        sdpOffer: 'v=0 offer',
        ringExpiresAt: requestedAt + 8_000,
      }),
    ]);
    expect(native.callKitEndCall).not.toHaveBeenCalled();
    expectNothingSent();
  });

  it.each([[undefined], [0]])('assumes 15 seconds when the push says %p', ringSeconds => {
    holdPending();
    attachIos([system({ ringSeconds })]);
    expect(calls().calls[0].ringExpiresAt).toBe(Date.now() + 15_000);
  });

  it('is asked for once when the system repeats it', async () => {
    const request = holdPending();
    const { incoming } = attachIos([system()]);
    incoming(system());
    await request.resolve([listed()]);
    incoming(system());
    expect(service.pending).toHaveBeenCalledTimes(1);
    expect(calls().calls).toHaveLength(1);
  });

  it.each([
    ['nothing', []],
    ['only another call', [listed({ call_id: 'another' })]],
  ])('ends as missed when the turn passed and the server lists %s', async (_, items) => {
    service.pending.mockResolvedValueOnce(items);
    attachIos([system()]);
    await flush();
    expect(calls().calls).toEqual([]);
    expect(calls().dismissedCallSids).toEqual([SID]);
    expect(native.callKitEndCall.mock.calls).toEqual([['uuid', 'unanswered']]);
    expect(showToast).not.toHaveBeenCalled();
    expectNothingSent();
    arqosCallHandlers.incoming(store, listed());
    expect(calls().calls).toEqual([]);
  });

  it('tries a failed request once more after a second, then keeps ringing', async () => {
    service.pending.mockRejectedValueOnce(new Error('Network Error'));
    service.pending.mockRejectedValueOnce(new Error('Network Error'));
    attachIos([system()]);
    await flush();
    expect(service.pending).toHaveBeenCalledTimes(1);
    await wait(1_000);
    expect(service.pending).toHaveBeenCalledTimes(2);
    await wait(5_000);
    expect(service.pending).toHaveBeenCalledTimes(2);
    expect(calls().calls).toHaveLength(1);
    // The regular sync completes it.
    service.pending.mockResolvedValueOnce([listed()]);
    await arqosCallSync.syncPending(store);
    expect(calls().calls[0]).toMatchObject({ sdpOffer: 'v=0 offer', systemUuid: 'uuid' });
  });

  it('is not removed by a sync while its own request is open', async () => {
    const request = holdPending();
    attachIos([system()]);
    jest.advanceTimersByTime(3_000);
    await arqosCallSync.syncPending(store, { isPoll: true });
    expect(calls().calls).toHaveLength(1);
    await request.resolve([listed()]);
    expect(calls().calls[0].sdpOffer).toBe('v=0 offer');
  });

  it('leaves the system screen when it was already over here', () => {
    store.dispatch(markCallDismissed(SID));
    attachIos([system()]);
    expect(calls().calls).toEqual([]);
    expect(native.callKitEndCall).toHaveBeenCalledWith('uuid', 'unanswered');
    expect(service.pending).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('push and socket for the same call', () => {
  afterEach(expectNoUpstream);

  it('merges the socket event into the adopted call', async () => {
    const request = holdPending();
    attachIos([system()]);
    arqosCallHandlers.incoming(store, listed({ ring_seconds: 9 }));
    const merged = expect.objectContaining({
      systemUuid: 'uuid',
      sdpOffer: 'v=0 offer',
      ringExpiresAt: Date.now() + 9_000,
    });
    expect(calls().calls).toEqual([merged]);
    // The list was made before the server put the call there.
    await request.resolve([]);
    expect(calls().calls).toEqual([merged]);
    expect(native.callKitEndCall).not.toHaveBeenCalled();
  });

  it('only links the system id to a call the socket had delivered', async () => {
    const { incoming } = attachIos();
    arqosCallHandlers.incoming(store, listed({ ring_seconds: 9 }));
    const before = calls().calls[0];
    jest.advanceTimersByTime(2_000);
    incoming(system());
    await flush();
    expect(calls().calls).toEqual([{ ...before, systemUuid: 'uuid' }]);
    expect(service.pending).not.toHaveBeenCalled();
  });
});

describe('answering on iOS', () => {
  afterEach(expectNoUpstream);
  const answerEvent: CallKitActionEvent = { type: 'answer', uuid: 'uuid', callSid: SID };

  it('waits for the pending request and claims exactly once', async () => {
    const request = holdPending();
    const { callKit, incoming } = attachIos([system({ answered: true })]);
    // The native module replays what happened before JavaScript was ready.
    incoming(system());
    callKit(answerEvent);
    await flush();
    expect(webrtcEngine.createAnswer).not.toHaveBeenCalled();
    expectNothingSent();
    await request.resolve([listed()]);
    expect(webrtcEngine.createAnswer).toHaveBeenCalledWith('v=0 offer', undefined);
    expect(service.preAccept.mock.calls).toEqual([[7, SID, 'v=0 answer', 1]]);
    expect(calls().calls[0].isActive).toBe(true);
    expect(service.pending).toHaveBeenCalledTimes(1);
    expect(native.callKitEndCall).not.toHaveBeenCalled();
  });

  it('claims as soon as the socket brings the offer', async () => {
    const request = holdPending();
    const { callKit } = attachIos([system()]);
    callKit(answerEvent);
    await flush();
    arqosCallHandlers.incoming(store, listed());
    await flush();
    expect(service.preAccept).toHaveBeenCalledTimes(1);
    await request.resolve([]);
    expect(calls().calls[0].isActive).toBe(true);
  });

  it('ends with a notice when the call is gone, sending nothing', async () => {
    const request = holdPending();
    const { callKit } = attachIos([system()]);
    callKit(answerEvent);
    await request.resolve([listed({ call_id: 'another' })]);
    expect(calls()).toMatchObject({ calls: [], isJoining: false, localCallSid: null });
    expect(calls().dismissedCallSids).toEqual([SID]);
    expect(native.callKitEndCall).toHaveBeenCalledWith('uuid', 'answered_elsewhere');
    expect(showToast.mock.calls).toEqual([[GONE]]);
    expectNothingSent();
  });

  it('gives the notice for a call that was over before it could be adopted', async () => {
    store.dispatch(markCallDismissed(SID));
    attachIos([system({ answered: true })]);
    await flush();
    expect(showToast.mock.calls).toEqual([[GONE]]);
    expectNothingSent();
  });

  it('asks again on the tap when the first requests failed', async () => {
    service.pending.mockRejectedValueOnce(new Error('Network Error'));
    service.pending.mockRejectedValueOnce(new Error('Network Error'));
    const { callKit } = attachIos([system()]);
    await flush();
    await wait(1_000);
    service.pending.mockResolvedValueOnce([listed()]);
    callKit(answerEvent);
    await flush();
    expect(service.preAccept).toHaveBeenCalledTimes(1);
  });

  it('tells the user when the server cannot be reached', async () => {
    service.pending.mockRejectedValue(new Error('Network Error'));
    const { callKit } = attachIos([system()]);
    callKit(answerEvent);
    await flush();
    await wait(1_000);
    expect(calls()).toMatchObject({ calls: [], isJoining: false, localCallSid: null });
    expect(showToast.mock.calls).toEqual([
      [{ message: 'CONVERSATION.CALLS.ARQOS.CONNECT_FAILED' }],
    ]);
    expect(firstEndReason()).toBe('failed');
    expectNothingSent();
  });

  it.each([
    [500, 'failed'],
    [503, 'failed'],
    [409, 'answered_elsewhere'],
    [404, 'answered_elsewhere'],
  ])('shows a claim refused with %i on the system screen as %s', async (status, reason) => {
    service.pending.mockResolvedValueOnce([listed()]);
    service.preAccept.mockRejectedValueOnce({ response: { status } });
    const { callKit } = attachIos([system()]);
    callKit(answerEvent);
    await flush();
    expect(calls().calls).toEqual([]);
    expect(firstEndReason()).toBe(reason);
  });

  it('shows audio that could not be prepared as a failed call', async () => {
    service.pending.mockResolvedValueOnce([listed()]);
    (webrtcEngine.createAnswer as jest.Mock).mockRejectedValueOnce(new Error('bad offer'));
    const { callKit } = attachIos([system()]);
    callKit(answerEvent);
    await flush();
    expect(firstEndReason()).toBe('failed');
  });

  it.each([
    ['removed', () => run(removeCall(SID))],
    ['dismissed by a cancel push', () => run(dismissCall(SID))],
  ])('does not bring back a call %s during the request', async (_, interrupt) => {
    const request = holdPending();
    const { callKit } = attachIos([system()]);
    callKit(answerEvent);
    await flush();
    interrupt();
    await request.resolve([listed()]);
    expect(calls()).toMatchObject({ calls: [], isJoining: false, localCallSid: null });
    expect(showToast.mock.calls).toEqual([[GONE]]);
    expectNothingSent();
  });

  it('stops at once when the contact hangs up during the request', async () => {
    const request = holdPending();
    const { callKit } = attachIos([system()]);
    callKit(answerEvent);
    await flush();
    arqosCallHandlers.terminated(
      store,
      { call_id: SID, status: 'completed', conversation_id: 42, account_id: 1 },
      jest.fn(),
    );
    await flush();
    expect(calls()).toMatchObject({ calls: [], isJoining: false });
    await request.resolve([listed()]);
    expect(calls().calls).toEqual([]);
    expectNothingSent();
  });

  it('lets the request decide when the turn is withdrawn after the tap', async () => {
    const request = holdPending();
    const { callKit } = attachIos([system()]);
    callKit(answerEvent);
    await flush();
    arqosCallHandlers.withdrawn(store, { call_id: SID, conversation_id: 42, account_id: 1 });
    await request.resolve([]);
    expect(calls().calls).toEqual([]);
    expect(showToast.mock.calls).toEqual([[GONE]]);
    expectNothingSent();
  });

  it('does not answer a call of another account, nor switches to it', async () => {
    const { callKit } = attachIos([system({ accountId: 2 })]);
    await flush();
    expect(calls().calls).toHaveLength(1);
    callKit(answerEvent);
    await flush();
    expect(service.pending).not.toHaveBeenCalled();
    expect(calls().calls).toEqual([]);
    expect(firstEndReason()).toBe('failed');
    expect(showToast.mock.calls).toEqual([[OTHER_ACCOUNT]]);
    expect(calls()).toMatchObject({ isJoining: false, localCallSid: null });
    // It may still ring once the user switches accounts, as the notice suggests.
    expect(calls().dismissedCallSids).toEqual([]);
    expectNothingSent();
  });
});

// The server also withdraws the call from the device that answered it.
describe('a call answered on the lock screen that started the app', () => {
  // The native side lists the call and, once JavaScript listens, repeats the events it kept.
  const start = async (call: SystemCall) => {
    const { incoming, callKit } = attachIos([call]);
    await flush();
    incoming(call);
    await flush();
    callKit({ type: 'answer', uuid: call.uuid, callSid: SID });
    await flush();
    return incoming;
  };

  it('of another account gives its notice once', async () => {
    await start(system({ accountId: 2, answered: true }));
    expect(showToast.mock.calls).toEqual([[OTHER_ACCOUNT]]);
    expect(calls()).toMatchObject({ calls: [], isJoining: false, localCallSid: null });
    expect(native.callKitEndCall.mock.calls).toEqual([['uuid', 'failed']]);
    expectNothingSent();
  });

  it('of another account rings again when the system reports it anew', async () => {
    const incoming = await start(system({ accountId: 2, answered: true }));
    incoming(system({ accountId: 2, uuid: 'uuid-2' }));
    expect(calls().calls).toEqual([
      expect.objectContaining({ callSid: SID, systemUuid: 'uuid-2' }),
    ]);
  });
});

describe('a withdrawal of the call this device answers', () => {
  afterEach(expectNoUpstream);
  const withdraw = () =>
    arqosCallHandlers.withdrawn(store, { call_id: SID, conversation_id: 42, account_id: 1 });

  it('changes nothing from the tap to the end', async () => {
    const request = holdPending();
    const { callKit } = attachIos([system()]);
    let finishAnswer!: (sdp: string) => void;
    (webrtcEngine.createAnswer as jest.Mock).mockImplementationOnce(
      () => new Promise(resolve => (finishAnswer = resolve)),
    );
    let finishClaim!: () => void;
    service.preAccept.mockImplementationOnce(() => new Promise(resolve => (finishClaim = resolve)));
    const withdrawnIsIgnored = async () => {
      const before = calls();
      withdraw();
      await flush();
      expect(calls()).toEqual(before);
      expect(before.calls).toHaveLength(1);
    };

    callKit({ type: 'answer', uuid: 'uuid', callSid: SID });
    await flush();
    await withdrawnIsIgnored();
    await request.resolve([listed()]);
    await withdrawnIsIgnored();
    finishAnswer('v=0 answer');
    await flush();
    await withdrawnIsIgnored();
    finishClaim();
    await flush();
    expect(calls().calls[0].isActive).toBe(true);
    await withdrawnIsIgnored();
    (setWebrtcConnectedHandler as jest.Mock).mock.calls.pop()![0]();
    await flush();
    expect(service.accept).toHaveBeenCalledTimes(1);
    await withdrawnIsIgnored();
    expect(native.callKitEndCall).not.toHaveBeenCalled();
    expect(webrtcEngine.hangup).not.toHaveBeenCalled();

    callKit(endEvent({ answered: true }));
    withdraw();
    await flush();
    expect(service.terminate.mock.calls).toEqual([[7, SID, 1]]);
    expect(service.pass).not.toHaveBeenCalled();
    expect(calls().calls).toEqual([]);
  });
});

describe('declining on iOS', () => {
  afterEach(expectNoUpstream);

  it('passes a call the app never adopted, which then cannot ring', async () => {
    const { callKit } = attachIos();
    callKit(endEvent());
    await flush();
    expect(service.pass.mock.calls).toEqual([[7, SID, 1]]);
    arqosCallHandlers.incoming(store, listed());
    expect(calls().calls).toEqual([]);
  });

  it('passes at once while the pending request is open', async () => {
    const request = holdPending();
    const { callKit } = attachIos([system()]);
    callKit(endEvent());
    await flush();
    expect(service.pass.mock.calls).toEqual([[7, SID, 1]]);
    await request.resolve([listed()]);
    expect(calls().calls).toEqual([]);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('gives up an answer that still waits for the request, passing once', async () => {
    const request = holdPending();
    const { callKit } = attachIos([system()]);
    callKit({ type: 'answer', uuid: 'uuid', callSid: SID });
    await flush();
    callKit(endEvent({ answered: true }));
    await flush();
    expect(service.pass.mock.calls).toEqual([[7, SID, 1]]);
    expect(calls()).toMatchObject({ calls: [], isJoining: false, localCallSid: null });
    expect(pendingJoin(SID)).toBeUndefined();
    await request.resolve([listed()]);
    expect(service.pass).toHaveBeenCalledTimes(1);
    expect(service.preAccept).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('finds the inbox in the pending list when the push did not name it', async () => {
    const { callKit } = attachIos();
    service.pending.mockResolvedValueOnce([listed({ inbox_id: 9 })]);
    callKit(endEvent({ inboxId: undefined }));
    await flush();
    expect(service.pass.mock.calls).toEqual([[9, SID, 1]]);
  });

  it('sends nothing when the inbox stays unknown', async () => {
    const { callKit } = attachIos([system({ inboxId: undefined })]);
    callKit(endEvent({ inboxId: undefined }));
    await flush();
    expect(service.pending).toHaveBeenCalledTimes(1);
    expectNothingSent();
  });

  it('passes a call of another account', async () => {
    const { callKit } = attachIos([system({ accountId: 2 })]);
    callKit(endEvent({ accountId: 2 }));
    await flush();
    expect(service.pass.mock.calls).toEqual([[7, SID, 2]]);
  });

  it('ends an answered call the app lost only when the server gave it to this user', async () => {
    const { callKit } = attachIos();
    callKit(endEvent({ answered: true }));
    await flush();
    expectNothingSent();
    service.callState.mockResolvedValueOnce({
      call_sid: SID,
      call_status: 'in-progress',
      call_agent_id: 1,
    });
    callKit(endEvent({ answered: true }));
    await flush();
    expect(service.terminate.mock.calls).toEqual([[7, SID, 1]]);
    expect(service.pass).not.toHaveBeenCalled();
  });
});

describe('notification actions on Android', () => {
  afterEach(expectNoUpstream);
  let detachCore: () => void;
  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
    detachCore = attachCallSessionCore();
  });
  afterEach(() => detachCore());

  it('answers after the pending request, claiming once', async () => {
    const request = holdPending();
    const applying = applyAndroid(action('answer'));
    await flush();
    expect(calls().localCallSid).toBe(SID);
    expectNothingSent();
    await request.resolve([listed()]);
    await applying;
    expect(service.preAccept.mock.calls).toEqual([[7, SID, 'v=0 answer', 1]]);
    expect(calls().calls[0].isActive).toBe(true);
    expect(native.reportCallState).not.toHaveBeenCalledWith('failed', SID);
  });

  it('closes the call screen with a notice when the call is gone', async () => {
    await applyAndroid(action('answer'));
    expect(calls()).toMatchObject({ calls: [], isJoining: false, localCallSid: null });
    expect(native.reportCallState).toHaveBeenCalledWith('failed', SID);
    expect(showToast.mock.calls).toEqual([[GONE]]);
    expectNothingSent();
  });

  it('does not answer a call of another account', async () => {
    await applyAndroid(action('answer', { accountId: 2 }));
    expect(calls()).toMatchObject({ calls: [], isJoining: false, localCallSid: null });
    expect(native.reportCallState).toHaveBeenCalledWith('failed', SID);
    expect(showToast.mock.calls).toEqual([[OTHER_ACCOUNT]]);
    expectNothingSent();
  });

  it('declines an unknown call with a pass, which it waits for', async () => {
    let finish: () => void = () => {};
    service.pass.mockImplementationOnce(() => new Promise(resolve => (finish = resolve)));
    let applied = false;
    const applying = applyAndroid(action('decline')).then(() => (applied = true));
    await flush();
    expect(service.pass.mock.calls).toEqual([[7, SID, 1]]);
    // The headless task lives only as long as this promise.
    expect(applied).toBe(false);
    // Nor does the phone keep ringing until the server replies.
    expect(native.endRingingCall).toHaveBeenCalledWith(SID);
    finish();
    await applying;
    expect(calls().dismissedCallSids).toEqual([SID]);
    expect(service.pending).not.toHaveBeenCalled();
  });

  it('declines a call the socket had delivered', async () => {
    arqosCallHandlers.incoming(store, listed());
    await applyAndroid(action('decline'));
    expect(service.pass.mock.calls).toEqual([[7, SID, 1]]);
    expect(calls().calls).toEqual([]);
  });

  it('answers a call the socket had delivered without asking for it', async () => {
    arqosCallHandlers.incoming(store, listed());
    await applyAndroid(action('answer'));
    expect(service.pending).not.toHaveBeenCalled();
    expect(service.preAccept).toHaveBeenCalledTimes(1);
  });

  it('ends a lost call only when the server gave it to this user', async () => {
    await applyAndroid(action('end'));
    expectNothingSent();
    expect(service.callState).toHaveBeenCalledWith(42, 1);
    expect(native.endRingingCall).not.toHaveBeenCalled();
    expect(native.reportCallState).toHaveBeenCalledWith('ended', SID);
  });
});

describe('the end of an answered call that the app lost', () => {
  afterEach(expectNoUpstream);
  const LOOKUPS_MS = 3_000;
  const state = (overrides: Partial<ArqosCallState> = {}): ArqosCallState => ({
    call_sid: SID,
    call_direction: 'inbound',
    call_status: 'in-progress',
    call_agent_id: 1,
    ...overrides,
  });
  const close = async (overrides: Partial<SystemCall> = {}) => {
    const closing = arqosSystemCall.closeUnadopted(store, system({ answered: true, ...overrides }));
    await flush();
    for (let i = 0; i < 6; i += 1) await wait(LOOKUPS_MS);
    await closing;
  };

  describe('in a wzz inbox', () => {
    beforeEach(() => loadInbox('wzz'));

    it('ends it when this device answered', async () => {
      service.callState.mockResolvedValue(state({ call_device_id: 'app:me' }));
      await close();
      expect(service.terminate.mock.calls).toEqual([[7, SID, 1]]);
      expect(service.pass).not.toHaveBeenCalled();
    });

    it.each<[string, Partial<ArqosCallState>]>([
      ['on the web panel', { call_device_id: null }],
      ['on another device', { call_device_id: 'app:other' }],
      ['by a server without the converter', {}],
      ['by someone else', { call_agent_id: 2, call_device_id: 'app:me' }],
      ['and replaced by another call', { call_sid: 'other', call_device_id: 'app:me' }],
      ['and over', { call_status: 'completed', call_device_id: 'app:me' }],
    ])('sends nothing when it was answered %s', async (_, overrides) => {
      service.callState.mockResolvedValue(state(overrides));
      await close();
      expectNothingSent();
    });

    it('passes it on when it still rings for the user', async () => {
      service.callState.mockResolvedValue(state({ call_status: 'ringing' }));
      await close();
      expect(service.pass.mock.calls).toEqual([[7, SID, 1]]);
      expect(service.terminate).not.toHaveBeenCalled();
    });

    it('ends it when the claim lands during the lookups', async () => {
      service.callState
        .mockResolvedValue(state({ call_device_id: 'app:me' }))
        .mockResolvedValueOnce(state({ call_status: 'ringing' }))
        .mockResolvedValueOnce(state({ call_status: 'ringing' }));
      await close();
      expect(service.terminate.mock.calls).toEqual([[7, SID, 1]]);
      expect(service.pass).not.toHaveBeenCalled();
    });

    it('sends nothing when the server cannot tell', async () => {
      service.callState.mockRejectedValue(new Error('Network Error'));
      await close();
      expectNothingSent();
    });

    // Android does not say who made the call.
    it.each(['ringing', 'in-progress'])(
      'ends a call the user made, never passing it on: %s',
      async status => {
        service.callState
          .mockResolvedValue(state({ call_direction: 'outbound', call_status: status }))
          .mockRejectedValueOnce(new Error('Network Error'));
        await close();
        expect(service.terminate.mock.calls).toEqual([[7, SID, 1]]);
        expect(service.pass).not.toHaveBeenCalled();
      },
    );

    it('sends nothing for a call the user made that is over', async () => {
      service.callState.mockResolvedValue(
        state({ call_direction: 'outbound', call_status: 'completed' }),
      );
      await close();
      expectNothingSent();
    });
  });

  describe('does not hold back the next action on Android', () => {
    const answerNext = async () => {
      service.callState.mockRejectedValue(new Error('Network Error'));
      service.pending.mockResolvedValue([listed({ call_id: 'next', inbox_id: 7 })]);
      const applying = applyAndroid(action('end'), action('answer', { callSid: 'next' }));
      await flush();
      return applying;
    };

    it('in a wzz inbox', async () => {
      loadInbox('wzz');
      await answerNext();
      expect(native.reportCallState).toHaveBeenCalledWith('ended', SID);
      expect(service.preAccept).toHaveBeenCalledTimes(1);
      expect(calls().localCallSid).toBe('next');
      // The headless task waits for it.
      let isSettled = false;
      actionDrainsSettled().then(() => (isSettled = true));
      await wait(LOOKUPS_MS);
      expect(isSettled).toBe(false);
      await wait(LOOKUPS_MS);
      expect(isSettled).toBe(true);
      expect(service.callState).toHaveBeenCalledTimes(3);
    });

    it('and holds a logout for 20 seconds at most, sending nothing after that', async () => {
      loadInbox('wzz');
      let answer!: (value: ArqosCallState) => void;
      service.callState.mockReturnValue(new Promise(resolve => (answer = resolve)));
      await arqosSystemCall.closeUnadopted(store, system({ answered: true }));
      let isSettled = false;
      actionDrainsSettled().then(() => (isSettled = true));
      await wait(19_999);
      expect(isSettled).toBe(false);
      await wait(1);
      expect(isSettled).toBe(true);
      answer(state({ call_direction: 'outbound' }));
      await flush();
      expectNothingSent();
    });

    it('and ends it afterwards when this device had answered', async () => {
      loadInbox('wzz');
      await answerNext();
      service.callState.mockResolvedValue(state({ call_device_id: 'app:me' }));
      await wait(LOOKUPS_MS);
      expect(service.terminate.mock.calls).toEqual([[7, SID, 1]]);
      expect(calls().localCallSid).toBe('next');
    });
  });

  describe.each([
    ['meta', 'wzz'],
    ['wzz', 'meta'],
  ])('in an inbox with a %s and a %s line', (primary, secondary) => {
    beforeEach(() => loadInbox(primary, secondary));

    it.each<[string, Partial<ArqosCallState>, 'terminate' | 'pass' | null]>([
      ['answered on this device', { call_device_id: 'app:me' }, 'terminate'],
      // A Meta call never has a device.
      ['answered through Meta', { call_provider: 'meta' }, 'terminate'],
      // The web panel may have just answered: the server records the device a little later.
      ['answered through wzz, without a device', { call_provider: 'wzz' }, null],
      ['answered without a device or a provider', {}, null],
      ['answered on the web panel', { call_device_id: null }, null],
      ['answered on another device', { call_device_id: 'app:other' }, null],
      ['still ringing', { call_status: 'ringing' }, 'pass'],
    ])('takes care of a call %s', async (_, overrides, request) => {
      service.callState.mockResolvedValue(state(overrides));
      await close();
      expect(service.terminate).toHaveBeenCalledTimes(request === 'terminate' ? 1 : 0);
      expect(service.pass).toHaveBeenCalledTimes(request === 'pass' ? 1 : 0);
    });

    const inStore = { callSid: SID, backend: 'arqos', callDirection: 'inbound' } as const;

    it('goes by the audio of a wzz call that is still in the store', async () => {
      store.dispatch(addCall({ ...inStore, media: 'wzz' }));
      service.callState.mockResolvedValue(state());
      await close();
      expectNothingSent();
    });

    it('goes by the offer of a Meta call that is still in the store', async () => {
      store.dispatch(addCall({ ...inStore, sdpOffer: 'v=0 offer' }));
      service.callState.mockResolvedValue(state({ call_device_id: 'app:other' }));
      await close();
      expect(service.terminate).toHaveBeenCalledTimes(1);
    });
  });

  it('does not take an inbox with two wzz lines for a Meta one', async () => {
    loadInbox('wzz', 'wzz');
    service.callState.mockResolvedValue(state());
    await close();
    expectNothingSent();
  });

  // What an earlier ZuckZap call left in the conversation says nothing about this one.
  it.each([null, 'app:other'])('ends a Meta call whatever the device says: %s', async device => {
    loadInbox('meta');
    service.callState.mockResolvedValue(state({ call_device_id: device }));
    await close();
    expect(service.terminate.mock.calls).toEqual([[7, SID, 1]]);
    expect(service.pass).not.toHaveBeenCalled();
  });

  // Such as right after a restart, or in another account.
  describe('in an unknown inbox', () => {
    beforeEach(() => store.dispatch({ type: 'test/inboxes', state: { ids: [], entities: {} } }));

    it.each<[string, Partial<ArqosCallState>, number]>([
      ['a Meta call', {}, 1],
      ['a wzz call answered here', { call_device_id: 'app:me' }, 1],
      ['a wzz call answered on the web panel', { call_device_id: null }, 0],
      ['a wzz call answered on another device', { call_device_id: 'app:other' }, 0],
    ])('%s', async (_, overrides, requests) => {
      service.callState.mockResolvedValue(state(overrides));
      await close();
      expect(service.terminate).toHaveBeenCalledTimes(requests);
      expect(service.pass).not.toHaveBeenCalled();
    });
  });

  // Its offer tells that it is Meta's, so the device of an earlier ZuckZap call says nothing.
  it.each([null, 'app:other'])(
    'ends a Meta call still in the store, its inbox unknown, whatever the device says: %s',
    async device => {
      store.dispatch({ type: 'test/inboxes', state: { ids: [], entities: {} } });
      store.dispatch(
        addCall({
          callSid: SID,
          backend: 'arqos',
          callDirection: 'inbound',
          sdpOffer: 'v=0 offer',
        }),
      );
      service.callState.mockResolvedValue(state({ call_device_id: device }));
      await close();
      expect(service.terminate.mock.calls).toEqual([[7, SID, 1]]);
      expect(service.pass).not.toHaveBeenCalled();
    },
  );

  it('declines a ringing wzz call with a pass', async () => {
    loadInbox('wzz');
    await close({ answered: false });
    expect(service.pass.mock.calls).toEqual([[7, SID, 1]]);
    expect(service.callState).not.toHaveBeenCalled();
  });
});

describe('upstream calls', () => {
  const upstream = { backend: undefined, callId: 9, ringSeconds: undefined };
  afterEach(() => {
    expect(service.pending).not.toHaveBeenCalled();
    expectNothingSent();
  });

  it('are adopted, answered and declined as before on iOS', async () => {
    const { callKit } = attachIos([system(upstream)]);
    expect(calls().calls[0]).toMatchObject({ callId: 9, systemUuid: 'uuid' });
    expect(calls().calls[0].backend).toBeUndefined();
    expect(calls().calls[0].ringExpiresAt).toBeUndefined();
    callKit({ type: 'answer', uuid: 'uuid', callSid: SID });
    await flush();
    expect(CallService.acceptWhatsappCall).toHaveBeenCalledWith(9, 'v=0 answer', 1);
    callKit(endEvent({ ...upstream, callSid: 'other', callId: 10 }));
    await flush();
    expect(CallService.rejectWhatsappCall).toHaveBeenCalledWith(10, 1);
  });

  it('are answered and declined as before on Android', async () => {
    await applyAndroid(action('answer', upstream));
    expect(CallService.acceptWhatsappCall).toHaveBeenCalledWith(9, 'v=0 answer', 1);
    await applyAndroid(action('decline', { ...upstream, callSid: 'other', callId: 10 }));
    expect(CallService.rejectWhatsappCall).toHaveBeenCalledWith(10, 1);
  });
});

describe('calls that JavaScript hands to the native side', () => {
  const ringing = { callSid: SID, provider: 'whatsapp', callDirection: 'inbound' } as const;
  const arqos = { ...ringing, backend: 'arqos', conversationDisplayId: 42 } as const;
  const report = async (call: Parameters<typeof addCall>[0]) => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    store.dispatch(addCall(call));
    await systemCall.reportRinging(store, calls().calls[0]);
    return native.callKitReportIncoming.mock.calls[0][0];
  };
  const remember = (call: Parameters<typeof addCall>[0]) => {
    jest.replaceProperty(Platform, 'OS', 'android');
    detach = attachCallSessionCore();
    store.dispatch(addCall(call));
    store.dispatch(markLocalCall(SID));
    return native.rememberCall.mock.calls[0];
  };

  it.each([
    [7_200, 8],
    [-500, 1],
  ])('reports an Arqos call to CallKit with %p ms left as %p s', async (left, ringSeconds) => {
    expect(await report({ ...arqos, ringExpiresAt: Date.now() + left })).toMatchObject({
      backend: 'arqos',
      conversationDisplayId: 42,
      ringSeconds,
    });
  });

  it('reports an upstream call to CallKit without the Arqos fields', async () => {
    const sent = await report({ ...ringing, callId: 9, conversationDisplayId: 42 });
    expect(sent).toMatchObject({ callSid: SID, callId: 9 });
    ['backend', 'ringSeconds', 'conversationDisplayId'].forEach(key =>
      expect(sent).not.toHaveProperty(key),
    );
  });

  it('remembers an Arqos call on Android under the keys of the push', () => {
    expect(remember({ ...arqos, inboxId: 7, ringExpiresAt: Date.now() + 7_200 })).toEqual([
      SID,
      {
        provider: 'whatsapp',
        inbox_id: '7',
        backend: 'arqos',
        conversation_display_id: '42',
        ring_seconds: '8',
      },
    ]);
  });

  it('gives back enough to end a claimed socket call after JavaScript restarted', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    arqosCallHandlers.incoming(store, listed());
    await systemCall.reportRinging(store, calls().calls[0]);
    const reported = native.callKitReportIncoming.mock.calls[0][0];
    store.dispatch({ type: 'test/reset' });
    // As after a restart: neither the call nor the inboxes are known.
    store.dispatch({ type: 'test/inboxes', state: { ids: [], entities: {} } });
    service.callState.mockResolvedValueOnce({
      call_sid: SID,
      call_status: 'in-progress',
      call_agent_id: 1,
    });
    const { callKit } = attachIos();
    callKit({ ...reported, type: 'end', uuid: 'uuid', answered: true, outgoing: false });
    await flush();
    expect(service.callState).toHaveBeenCalledWith(42, 1);
    expect(service.terminate.mock.calls).toEqual([[7, SID, 1]]);
    expectNoUpstream();
  });

  it('remembers an upstream call on Android as before', () => {
    expect(remember({ ...ringing, callId: 9 })).toEqual([SID, { id: '9', provider: 'whatsapp' }]);
  });
});

it('resolves adoption for callers that wait for it', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  service.pending.mockResolvedValueOnce([listed()]);
  await expect(arqosSystemCall.adopt(store, system())).resolves.toBe('ready');
  await expect(arqosSystemCall.adopt(store, system())).resolves.toBe('ready');
  store.dispatch(removeCall(SID));
  await expect(arqosSystemCall.adopt(store, system())).resolves.toBe('gone');
});
