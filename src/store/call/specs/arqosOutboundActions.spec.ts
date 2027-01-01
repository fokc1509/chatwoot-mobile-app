import { Alert, AppState, Platform } from 'react-native';

import type { AppDispatch } from '@/store';
import { store } from '@/store';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosConnectResult, ArqosIncomingEvent } from '@/services/voice/arqos/arqosCallTypes';
import type { CallKitActionEvent, SystemCall } from '@/services/voice/chatwootCalls';
import { applyPendingCallAction, attachCallSessionCore } from '@/services/voice/callSessionCore';
import { systemCall } from '@/services/voice/systemCall';
import {
  setWebrtcConnectedHandler,
  setWebrtcConnectionLostHandler,
  webrtcEngine,
} from '@/services/voice/webrtcEngine';
import { showToast as toast } from '@/utils/toastUtils';

import nativeModule from '../../../../modules/chatwoot-calls/src/ChatwootCallsModule';
import { arqosCallActions } from '../arqosCallActions';
import { arqosCallHandlers } from '../arqosCallHandlers';
import { arqosCallSync } from '../arqosCallSync';
import { arqosOutboundActions, checkOutboundPickup } from '../arqosOutboundActions';
import { permissionRequested, selectArqosCallPermission } from '../arqosPermissionSlice';
import { callActions } from '../callActions';
import { addCall, clearActiveCall, clearLocalCall, removeCall, setSystemUuid } from '../callSlice';
import { CallService } from '../callService';

jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  const arqosPermissions = require('@/store/call/arqosPermissionSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const inbox = { id: 7, callingEnabled: true, whatsappCallingConfig: { provider: 'meta' } };
  const user = { id: 1, account_id: 1, accounts: [] };
  const reducer = combineReducers({
    calls,
    arqosPermissions,
    auth: (state: { user: unknown } = { user }, action: { type: string }) =>
      action.type === 'auth/logout' ? { user: null } : state,
    inboxes: (state = { ids: [7], entities: { 7: inbox } }) => state,
    conversations: (state = { ids: [42], entities: { 42: { id: 42 } } }) => state,
  });
  return {
    store: configureStore({
      reducer: (state: { auth: unknown } | undefined, action: { type: string }) => {
        if (action.type === 'test/reset') return reducer(undefined, action);
        // As the app's root reducer does.
        if (action.type === 'auth/logout') return reducer({ auth: state?.auth } as never, action);
        return reducer(state as never, action);
      },
    }),
  };
});
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('react-native-permissions', () => ({ openSettings: jest.fn() }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('react-native-device-info', () => ({ isEmulatorSync: () => false }));
jest.mock('@/services/voice/callerInfo', () => ({
  selectCallerInfo: () => ({ name: 'Ana', phone: '', inboxName: '', avatar: '' }),
}));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: {
    connect: jest.fn(),
    pending: jest.fn(),
    preAccept: jest.fn(),
    accept: jest.fn(),
    pass: jest.fn(),
    terminate: jest.fn(),
    callState: jest.fn(),
    resetRtcConfig: jest.fn(),
  },
}));
jest.mock('@/services/voice/webrtcEngine', () => ({
  setWebrtcConnectedHandler: jest.fn(),
  setWebrtcConnectionLostHandler: jest.fn(),
  setMicrophoneGrantedHandler: jest.fn(),
  webrtcEngine: {
    createOffer: jest.fn(),
    createAnswer: jest.fn(async () => 'v=0 inbound answer'),
    applyAnswer: jest.fn(),
    hangup: jest.fn(),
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
    callKitStartOutgoing: jest.fn(async () => 'uuid'),
    callKitRequestEnd: jest.fn(async () => {}),
    callKitEndCall: jest.fn(),
    takePendingCallAction: jest.fn(() => null),
    reportCallState: jest.fn(),
  },
}));
// Any call into upstream's service is a failure of the delegation.
jest.mock('../callService', () => ({
  CallService: {
    initiateWhatsappCall: jest.fn(),
    acceptWhatsappCall: jest.fn(),
    getWhatsappCall: jest.fn(),
    getRingingCalls: jest.fn(),
    joinConference: jest.fn(),
    leaveConference: jest.fn(),
    rejectWhatsappCall: jest.fn(),
    terminateWhatsappCall: jest.fn(),
  },
}));

const SID = 'wacid.out';
const text = (key: string) => ({ message: `CONVERSATION.CALLS.ARQOS.${key}` });
const service = ArqosCallService as jest.Mocked<typeof ArqosCallService>;
const engine = webrtcEngine as jest.Mocked<typeof webrtcEngine>;
const showToast = toast as jest.MockedFunction<typeof toast>;
const native = nativeModule as unknown as Record<string, jest.Mock>;
const run = store.dispatch as AppDispatch;
const calls = () => store.getState().calls;
const permission = () => selectArqosCallPermission(store.getState(), 1, 42);

const flush = async () => {
  for (let i = 0; i < 8; i += 1) await new Promise(resolve => setImmediate(resolve));
};
const wait = async (ms: number) => {
  jest.advanceTimersByTime(ms);
  await flush();
};
const deferred = <T = void>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
};
const httpError = (status: number, data?: unknown) => ({ response: { status, data } });
const RINGING: ArqosConnectResult = {
  kind: 'ringing',
  callId: SID,
  inboxId: 7,
  line: 'primary',
  provider: 'meta',
};
const PERMISSION_REQUIRED: ArqosConnectResult = {
  kind: 'permission_required',
  inboxId: 7,
  line: 'primary',
  requested: true,
  alternate: null,
};
const PLACED = {
  call_sid: SID,
  call_direction: 'outbound',
  call_status: 'ringing',
  call_agent_id: 1,
  inbox_id: 7,
};

const start = (overrides = {}) =>
  run(
    arqosOutboundActions.start({
      accountId: 1,
      conversationDisplayId: 42,
      inboxId: 7,
      caller: { name: 'Ana', phone: '+5511999990000' },
      ...overrides,
    }),
  ).unwrap();
const answer = (overrides = {}) =>
  arqosCallHandlers.answer(store, {
    call_id: SID,
    sdp: 'v=0\r\na=setup:actpass\r\n',
    account_id: 1,
    conversation_id: 42,
    ...overrides,
  });
/** The WebRTC session of the last call connects. */
const connectAudio = () => (setWebrtcConnectedHandler as jest.Mock).mock.calls.pop()![0]();
const loseConnection = () =>
  (setWebrtcConnectionLostHandler as jest.Mock).mock.calls.find(([handler]) => handler)![0]();
// What the socket connector passes for a call whose audio is on this device.
const hangupIfLocal = (callSid: string) => {
  webrtcEngine.hangup();
  run(clearActiveCall());
  run(clearLocalCall(callSid));
};
const terminated = () =>
  arqosCallHandlers.terminated(
    store,
    { call_id: SID, status: 'completed', conversation_id: 42, account_id: 1 },
    hangupIfLocal,
  );
const incoming: ArqosIncomingEvent = {
  call_id: 'wacid.in',
  sdp: 'v=0 offer',
  conversation_id: 50,
  inbox_id: 7,
  account_id: 1,
  provider: 'meta',
  ring_seconds: 15,
};

const expectIdle = () => {
  expect(calls()).toMatchObject({
    calls: [],
    localCallSid: null,
    isJoining: false,
    placingCall: null,
  });
  expect(engine.hangup).toHaveBeenCalled();
};
const expectTerminated = () => expect(service.terminate.mock.calls).toEqual([[7, SID, 1]]);

let detachCore: () => void;
let detachSystem: () => void = () => {};
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate'] });
  jest.clearAllMocks();
  jest.replaceProperty(Platform, 'OS', 'android');
  store.dispatch({ type: 'test/reset' });
  service.connect.mockReset().mockResolvedValue(RINGING);
  service.terminate.mockReset().mockResolvedValue(undefined);
  service.callState.mockReset().mockResolvedValue({});
  service.pending.mockReset().mockResolvedValue([]);
  service.preAccept.mockReset().mockResolvedValue(undefined);
  // On a call made by the user, a pass would run the inbound queue on the server.
  service.pass.mockReset().mockImplementation(() => {
    throw new Error('pass must never be sent for an outbound call');
  });
  engine.createOffer.mockReset().mockResolvedValue('v=0 offer');
  engine.applyAnswer.mockReset().mockResolvedValue(undefined);
  engine.hangup.mockReset().mockResolvedValue(undefined);
  engine.hasConnectionFailed.mockReset().mockReturnValue(false);
  native.takePendingCallAction.mockReset().mockReturnValue(null);
  native.getPendingCalls.mockReset().mockReturnValue([]);
  detachCore = attachCallSessionCore();
});
afterEach(async () => {
  // Lets every lookup run out, so that none reaches the next test.
  await wait(5_000);
  await wait(10_000);
  await wait(30_000);
  await wait(60_000);
  detachSystem();
  detachSystem = () => {};
  detachCore();
  jest.useRealTimers();
  expect(service.pass).not.toHaveBeenCalled();
  Object.values(CallService).forEach(request => expect(request).not.toHaveBeenCalled());
});

describe('placing a call', () => {
  it('shows it while it is placed, then rings, and is active once the audio connects', async () => {
    const response = deferred<ArqosConnectResult>();
    service.connect.mockReturnValueOnce(response.promise);
    const starting = start();
    expect(calls().placingCall).toMatchObject({
      backend: 'arqos',
      accountId: 1,
      inboxId: 7,
      caller: { name: 'Ana' },
    });
    await flush();
    expect(service.connect.mock.calls).toEqual([
      [42, { provider: 'meta', sdp: 'v=0 offer', line: 'primary', accountId: 1 }],
    ]);
    response.resolve(RINGING);
    await expect(starting).resolves.toBe('ringing');
    expect(calls()).toMatchObject({ placingCall: null, localCallSid: SID });
    expect(calls().calls).toEqual([
      expect.objectContaining({
        callSid: SID,
        backend: 'arqos',
        callDirection: 'outbound',
        conversationDisplayId: 42,
        inboxId: 7,
        accountId: 1,
        caller: { name: 'Ana', phone: '+5511999990000' },
        isActive: false,
      }),
    ]);
    expect(calls().calls[0]).not.toHaveProperty('ringExpiresAt');

    answer();
    await flush();
    expect(engine.applyAnswer.mock.calls).toEqual([['v=0\r\na=setup:active\r\n']]);
    expect(calls().calls[0].isActive).toBe(false);
    connectAudio();
    expect(calls().calls[0]).toMatchObject({ isActive: true, activeSince: Date.now() });
    await wait(120_000);
    expect(calls().calls[0].isActive).toBe(true);
    expect(showToast).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
    await run(callActions.endCall());
    expectTerminated();
    expectIdle();
  });

  it('does not touch the choices the user made while it rang', async () => {
    await start();
    await run(callActions.toggleMute());
    engine.setMuted.mockClear();
    answer();
    connectAudio();
    await flush();
    expect(engine.setMuted).toHaveBeenLastCalledWith(true);
    expect(calls().isMuted).toBe(true);
  });

  it.each([
    ['is being placed', async () => void start()],
    ['rings', async () => void (await start())],
    [
      'is active',
      async () => {
        await start();
        answer();
        connectAudio();
      },
    ],
    [
      'is being answered',
      async () => {
        service.preAccept.mockReturnValueOnce(new Promise(() => {}));
        arqosCallHandlers.incoming(store, incoming);
        run(callActions.joinCall('wacid.in'));
      },
    ],
    ['rings for the user', async () => arqosCallHandlers.incoming(store, incoming)],
  ])('is busy while another call %s, and sends nothing', async (_, prepare) => {
    await prepare();
    await flush();
    service.connect.mockClear();
    engine.createOffer.mockClear();
    const before = calls();
    await expect(start({ conversationDisplayId: 43 })).resolves.toBe('busy');
    expect(calls()).toEqual(before);
    expect(service.connect).not.toHaveBeenCalled();
    expect(engine.createOffer).not.toHaveBeenCalled();
    store.dispatch({ type: 'test/reset' });
  });
});

describe('a call that cannot be placed', () => {
  it.each([
    [401, 'forbidden', { message: 'ERRORS.NOT_ALLOWED' }],
    [500, 'failed', text('OUTBOUND_FAILED')],
    [404, 'failed', text('OUTBOUND_FAILED')],
  ])('after a %i is %s, with one notice', async (status, result, notice) => {
    service.connect.mockRejectedValueOnce(
      httpError(status, { error: 'You are not authorized to do this action' }),
    );
    await expect(start()).resolves.toBe(result);
    expectIdle();
    expect(showToast.mock.calls).toEqual([[notice]]);
    await wait(10_000);
    expect(service.callState).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it('is silent for a lost session', async () => {
    service.connect.mockRejectedValueOnce(httpError(401, { errors: ['Sign in first'] }));
    await expect(start()).resolves.toBe('failed');
    expectIdle();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('asks for the microphone when it is denied', async () => {
    const { currentState } = AppState;
    Object.assign(AppState, { currentState: 'active' });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const denied = Object.assign(new Error('denied'), { name: 'MicrophoneDeniedError' });
    engine.createOffer.mockRejectedValueOnce(denied);
    await expect(start()).resolves.toBe('failed');
    Object.assign(AppState, { currentState });
    expect(alert).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
    expect(service.connect).not.toHaveBeenCalled();
    expect(calls().placingCall).toBeNull();
  });

  it('tells the user when the audio cannot be prepared', async () => {
    engine.createOffer.mockRejectedValueOnce(new Error('No local description'));
    await expect(start()).resolves.toBe('failed');
    expect(showToast.mock.calls).toEqual([[text('OUTBOUND_FAILED')]]);
    expect(service.connect).not.toHaveBeenCalled();
    expectIdle();
  });
});

describe('a contact who has to allow the call first', () => {
  const event = { conversation_id: 42, inbox_id: 7, account_id: 1 };
  beforeEach(() => service.connect.mockResolvedValueOnce(PERMISSION_REQUIRED));

  it('releases the microphone, keeps no call and waits', async () => {
    await expect(start()).resolves.toBe('permission_required');
    expectIdle();
    expect(permission()).toBe('waiting');
    expect(showToast.mock.calls).toEqual([[text('PERMISSION_REQUESTED')]]);
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it.each([
    ['APPROVED', 'approved', 'PERMISSION_APPROVED'],
    ['DENIED', 'denied', 'PERMISSION_DENIED'],
  ])('tells the user when it is %s, without calling', async (status, state, key) => {
    await start();
    showToast.mockClear();
    arqosCallHandlers.permissionUpdate(store, { ...event, status });
    await flush();
    expect(permission()).toBe(state);
    expect(showToast.mock.calls).toEqual([[text(key)]]);
    expect(service.connect).toHaveBeenCalledTimes(1);
  });

  it('is forgotten once a call goes through', async () => {
    await start();
    arqosCallHandlers.permissionUpdate(store, { ...event, status: 'APPROVED' });
    await expect(start()).resolves.toBe('ringing');
    expect(permission()).toBeUndefined();
  });

  it('is told after a restart when the conversation is known', () => {
    service.connect.mockReset();
    arqosCallHandlers.permissionUpdate(store, { ...event, status: 'APPROVED' });
    expect(permission()).toBe('approved');
    expect(showToast).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['of an unknown conversation', { conversation_id: 99 }],
    ['of another account', { account_id: 2 }],
    ['with another status', { status: 'EXPIRED' }],
  ])('ignores an update %s', async (_, overrides) => {
    await start();
    showToast.mockClear();
    const before = store.getState().arqosPermissions;
    arqosCallHandlers.permissionUpdate(store, { ...event, status: 'APPROVED', ...overrides });
    expect(store.getState().arqosPermissions).toEqual(before);
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each([
    ['APPROVED', 'approved', 'PERMISSION_APPROVED'],
    ['DENIED', 'denied', 'PERMISSION_DENIED'],
  ])('keeps an update of the alternate line apart: %s', async (status, state, key) => {
    await start();
    showToast.mockClear();
    arqosCallHandlers.permissionUpdate(store, { ...event, line: 'secondary', status });
    expect(store.getState().arqosPermissions).toEqual({
      '1:42': 'waiting',
      '1:42:secondary': state,
    });
    expect(showToast.mock.calls).toEqual([[text(key)]]);
  });

  it('tells an update of an unknown conversation only for the line that waits', () => {
    service.connect.mockReset();
    const target = { accountId: 1, conversationDisplayId: 99 };
    run(permissionRequested({ ...target, line: 'secondary' }));
    const update = { ...event, conversation_id: 99, status: 'APPROVED' };
    arqosCallHandlers.permissionUpdate(store, { ...update, line: 'primary' });
    expect(showToast).not.toHaveBeenCalled();
    arqosCallHandlers.permissionUpdate(store, { ...update, line: 'secondary' });
    expect(store.getState().arqosPermissions).toEqual({ '1:99:secondary': 'approved' });
    expect(showToast).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['primary', { '1:42:secondary': 'waiting' }],
    ['secondary', { '1:42': 'waiting' }],
  ] as const)('is forgotten only for the line that rings: %s', async (line, left) => {
    const target = { accountId: 1, conversationDisplayId: 42 };
    run(permissionRequested(target));
    run(permissionRequested({ ...target, line: 'secondary' }));
    service.connect.mockReset().mockResolvedValueOnce({ ...RINGING, line });
    await expect(start()).resolves.toBe('ringing');
    expect(store.getState().arqosPermissions).toEqual(left);
  });

  it('is remembered, without a notice, when the user had given up', async () => {
    const response = deferred<ArqosConnectResult>();
    service.connect.mockReset().mockReturnValueOnce(response.promise);
    const starting = start();
    await flush();
    await run(callActions.cancelPlacingCall());
    response.resolve(PERMISSION_REQUIRED);
    await expect(starting).resolves.toBe('cancelled');
    expect(permission()).toBe('waiting');
    expect(showToast).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
  });
});

describe('giving up while the call is placed', () => {
  it('sends nothing when the offer was not ready', async () => {
    const offer = deferred<string>();
    engine.createOffer.mockReturnValueOnce(offer.promise);
    const starting = start();
    await run(callActions.cancelPlacingCall());
    offer.reject(new Error('Superseded by a newer call'));
    await expect(starting).resolves.toBe('cancelled');
    expect(service.connect).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expectIdle();
  });

  it('ends the call on the server when its id arrives later', async () => {
    const response = deferred<ArqosConnectResult>();
    service.connect.mockReturnValueOnce(response.promise);
    const starting = start();
    await flush();
    await run(callActions.cancelPlacingCall());
    expectIdle();
    response.resolve(RINGING);
    await expect(starting).resolves.toBe('cancelled');
    expectTerminated();
    expectIdle();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('looks the call up when the response never comes', async () => {
    const response = deferred<ArqosConnectResult>();
    service.connect.mockReturnValueOnce(response.promise);
    service.callState.mockResolvedValue(PLACED);
    const starting = start();
    await flush();
    await run(callActions.cancelPlacingCall());
    response.reject(new Error('timeout'));
    await expect(starting).resolves.toBe('cancelled');
    await flush();
    expectTerminated();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('places the next call to the contact only after the first is over on the server', async () => {
    const first = deferred<ArqosConnectResult>();
    service.connect.mockReturnValueOnce(first.promise);
    const ending = deferred();
    service.terminate.mockReturnValueOnce(ending.promise);
    start();
    await flush();
    await run(callActions.cancelPlacingCall());
    service.connect.mockResolvedValueOnce({ ...RINGING, callId: 'wacid.2' });
    const second = start();
    await flush();
    first.resolve(RINGING);
    await flush();
    expect(service.connect).toHaveBeenCalledTimes(1);
    ending.resolve();
    await expect(second).resolves.toBe('ringing');
    expect(calls().calls.map(call => call.callSid)).toEqual(['wacid.2']);
    expectTerminated();
  });

  it('asks nothing in the name of the next user after a logout', async () => {
    const response = deferred<ArqosConnectResult>();
    service.connect.mockReturnValueOnce(response.promise);
    const starting = start();
    await flush();
    store.dispatch({ type: 'auth/logout' });
    response.resolve(RINGING);
    await expect(starting).resolves.toBe('cancelled');
    expect(service.terminate).not.toHaveBeenCalled();
    expect(calls().calls).toEqual([]);
  });
});

describe('a connect without a response', () => {
  it.each([
    ['no answer', new Error('timeout of 20000ms exceeded')],
    ['502', httpError(502)],
  ])('(%s) fails with a notice and ends the call the server placed', async (_, error) => {
    service.connect.mockRejectedValueOnce(error);
    service.callState.mockResolvedValueOnce({}).mockResolvedValueOnce(PLACED);
    await expect(start()).resolves.toBe('failed');
    expectIdle();
    expect(showToast.mock.calls).toEqual([[text('OUTBOUND_FAILED')]]);
    await flush();
    expect(service.callState).toHaveBeenCalledWith(42, 1);
    expect(service.terminate).not.toHaveBeenCalled();
    await wait(5_000);
    expectTerminated();
    await wait(60_000);
    expect(service.callState).toHaveBeenCalledTimes(2);
  });

  it('takes the inbox from the conversation when the caller did not know it', async () => {
    service.connect.mockRejectedValueOnce(new Error('timeout'));
    service.callState.mockResolvedValueOnce({ ...PLACED, inbox_id: 9 });
    await start({ inboxId: undefined });
    await flush();
    expect(service.terminate.mock.calls).toEqual([[9, SID, 1]]);
  });

  it.each([
    ['an inbound call', { ...PLACED, call_direction: 'inbound' }],
    ['a call of someone else', { ...PLACED, call_agent_id: 2 }],
    ['a call that is over', { ...PLACED, call_status: 'completed' }],
  ])('sends nothing when the conversation shows %s', async (_, state) => {
    service.connect.mockRejectedValueOnce(new Error('timeout'));
    service.callState.mockResolvedValue(state);
    await start();
    await flush();
    await wait(5_000);
    await wait(10_000);
    await wait(30_000);
    await wait(60_000);
    expect(service.callState).toHaveBeenCalledTimes(4);
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it('still finds a call that the server placed late, 45 seconds after the failure', async () => {
    service.connect.mockRejectedValueOnce(new Error('timeout'));
    await start();
    await flush();
    await wait(5_000);
    await wait(10_000);
    service.callState.mockResolvedValue(PLACED);
    await wait(29_999);
    expect(service.terminate).not.toHaveBeenCalled();
    await wait(1);
    expectTerminated();
  });

  it('is busy, with a notice, for the same contact until the lookup is over', async () => {
    service.connect.mockRejectedValueOnce(new Error('timeout'));
    await start();
    showToast.mockClear();
    engine.createOffer.mockClear();
    await expect(start()).resolves.toBe('busy');
    expect(showToast.mock.calls).toEqual([[text('PREVIOUS_ENDING')]]);
    expect(engine.createOffer).not.toHaveBeenCalled();
    expect(calls().placingCall).toBeNull();
    service.callState.mockResolvedValueOnce(PLACED);
    await wait(5_000);
    expectTerminated();
    await expect(start()).resolves.toBe('ringing');
  });

  it('does not hold back a call to another contact', async () => {
    service.connect.mockRejectedValueOnce(new Error('timeout'));
    await start();
    await expect(start({ conversationDisplayId: 43 })).resolves.toBe('ringing');
  });

  it('never ends the retry of a cancelled call whose connect fails meanwhile', async () => {
    const first = deferred<ArqosConnectResult>();
    service.connect.mockReturnValueOnce(first.promise);
    const cancelled = start();
    await flush();
    await run(callActions.cancelPlacingCall());
    const retry = start();
    await flush();
    first.reject(new Error('timeout'));
    await expect(cancelled).resolves.toBe('cancelled');
    await expect(retry).resolves.toBe('busy');
    expect(service.connect).toHaveBeenCalledTimes(1);
    expect(showToast.mock.calls).toEqual([[text('PREVIOUS_ENDING')]]);
    expectIdle();
  });
});

describe('an end that the server did not confirm', () => {
  const noResponse = new Error('Network Error');

  it.each([
    ['no response', noResponse],
    ['408', httpError(408)],
    ['429', httpError(429)],
    ['500', httpError(500)],
    ['502', httpError(502)],
  ])('(%s) is repeated for as long as the call still rings', async (_, error) => {
    service.terminate.mockRejectedValueOnce(error).mockRejectedValueOnce(error);
    service.callState.mockResolvedValue(PLACED);
    await start();
    await run(callActions.rejectIncomingCall(SID));
    expectIdle();
    await flush();
    expect(service.terminate).toHaveBeenCalledTimes(2);
    await wait(5_000);
    expect(service.terminate.mock.calls).toEqual(Array(3).fill([7, SID, 1]));
    await wait(60_000);
    expect(service.terminate).toHaveBeenCalledTimes(3);
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each([
    ['is over', { ...PLACED, call_status: 'completed' }, 1],
    ['shows another call', { ...PLACED, call_sid: 'wacid.other' }, 4],
  ])('sends nothing more when the conversation %s', async (_, state, lookups) => {
    service.terminate.mockRejectedValueOnce(noResponse);
    service.callState.mockResolvedValue(state);
    await start();
    await run(callActions.rejectIncomingCall(SID));
    await flush();
    await wait(5_000);
    await wait(10_000);
    await wait(30_000);
    expect(service.callState).toHaveBeenCalledTimes(lookups);
    expectTerminated();
  });

  it('is not repeated after a refusal', async () => {
    service.terminate.mockRejectedValueOnce(httpError(404));
    await start();
    await run(callActions.rejectIncomingCall(SID));
    await wait(60_000);
    expect(service.callState).not.toHaveBeenCalled();
  });

  it('is repeated for a call whose id arrived after the user gave up', async () => {
    const response = deferred<ArqosConnectResult>();
    service.connect.mockReturnValueOnce(response.promise);
    service.terminate.mockRejectedValueOnce(noResponse);
    service.callState.mockResolvedValue(PLACED);
    start();
    await flush();
    await run(callActions.cancelPlacingCall());
    response.resolve(RINGING);
    await flush();
    expect(service.terminate).toHaveBeenCalledTimes(2);
  });

  it('holds the next call to the contact back, also while its request is open', async () => {
    await start();
    const ending = deferred();
    service.terminate.mockReturnValueOnce(ending.promise);
    run(callActions.rejectIncomingCall(SID));
    await flush();
    service.connect.mockClear();
    const next = start();
    await flush();
    expect(service.connect).not.toHaveBeenCalled();
    ending.reject(noResponse);
    await expect(next).resolves.toBe('busy');
    expect(service.connect).not.toHaveBeenCalled();
  });
});

describe('a call that the server placed through another provider', () => {
  const other: ArqosConnectResult = { kind: 'other_provider', callId: SID, inboxId: 7 };

  it('is ended at once, with a notice', async () => {
    service.connect.mockResolvedValueOnce(other);
    await expect(start()).resolves.toBe('failed');
    expectTerminated();
    expectIdle();
    expect(showToast.mock.calls).toEqual([[text('OUTBOUND_FAILED')]]);
  });
});

describe('a logout', () => {
  it('stops the lookup, and leaves nothing for the next session', async () => {
    service.connect.mockRejectedValueOnce(new Error('timeout'));
    await start();
    await flush();
    expect(service.callState).toHaveBeenCalledTimes(1);
    store.dispatch({ type: 'auth/logout' });
    // Until the session is closed, every call is refused.
    await flush();
    store.dispatch({ type: 'test/reset' });
    await expect(start()).resolves.toBe('ringing');
    await wait(5_000);
    expect(service.callState).toHaveBeenCalledTimes(1);
  });

  it('drops the limit and the audio handler of the call', async () => {
    await start();
    const before = jest.getTimerCount();
    store.dispatch({ type: 'auth/logout' });
    expect(jest.getTimerCount()).toBeLessThan(before);
    expect(setWebrtcConnectedHandler).toHaveBeenLastCalledWith(null);
  });

  it('forgets the credentials of the converters', () => {
    expect(service.resetRtcConfig).not.toHaveBeenCalled();
    store.dispatch({ type: 'auth/logout' });
    expect(service.resetRtcConfig).toHaveBeenCalledTimes(1);
  });
});

describe('the answer', () => {
  it('waits for the response of connect when it comes first', async () => {
    const response = deferred<ArqosConnectResult>();
    service.connect.mockReturnValueOnce(response.promise);
    const starting = start();
    await flush();
    answer();
    expect(engine.applyAnswer).not.toHaveBeenCalled();
    response.resolve(RINGING);
    await starting;
    expect(engine.applyAnswer.mock.calls).toEqual([['v=0\r\na=setup:active\r\n']]);
  });

  it('is applied once', async () => {
    await start();
    answer();
    answer();
    connectAudio();
    answer();
    expect(engine.applyAnswer).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['this device did not place', { call_id: 'wacid.web' }],
    ['without its SDP', { sdp: null }],
  ])('is ignored for a call %s', async (_, overrides) => {
    answer(overrides);
    await start();
    answer(overrides);
    expect(engine.applyAnswer).not.toHaveBeenCalled();
    // The real one still counts.
    answer();
    expect(engine.applyAnswer).toHaveBeenCalledTimes(1);
  });

  it('ends the call when it cannot be applied', async () => {
    engine.applyAnswer.mockRejectedValueOnce(new Error('bad answer'));
    await start();
    answer();
    await flush();
    expectTerminated();
    expectIdle();
    expect(showToast.mock.calls).toEqual([[text('CONNECT_FAILED')]]);
  });

  it('gives the audio 20 seconds to connect', async () => {
    await start();
    await wait(10_000);
    answer();
    await wait(19_999);
    expect(calls().calls).toHaveLength(1);
    await wait(1);
    expectTerminated();
    expectIdle();
    expect(showToast.mock.calls).toEqual([[text('CONNECT_FAILED')]]);
  });
});

describe('the ring limit', () => {
  it('ends an unanswered call after 60 seconds', async () => {
    await start();
    await wait(59_999);
    expect(service.terminate).not.toHaveBeenCalled();
    await wait(1);
    expectTerminated();
    expectIdle();
    expect(showToast.mock.calls).toEqual([[text('NO_ANSWER')]]);
    // Meta's own event and a late answer come afterwards.
    terminated();
    answer();
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(engine.applyAnswer).not.toHaveBeenCalled();
  });

  it('does not cut off an answer that came just in time', async () => {
    await start();
    await wait(59_000);
    answer();
    await wait(2_000);
    expect(calls().calls).toHaveLength(1);
    connectAudio();
    await wait(60_000);
    expect(calls().calls[0].isActive).toBe(true);
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it('does not reach the next call', async () => {
    await start();
    await wait(50_000);
    await run(callActions.rejectIncomingCall(SID));
    service.connect.mockResolvedValueOnce({ ...RINGING, callId: 'wacid.2' });
    await start();
    await wait(50_000);
    expect(calls().calls.map(call => call.callSid)).toEqual(['wacid.2']);
    expectTerminated();
    expect(showToast).not.toHaveBeenCalled();
  });
});

describe('the moment the contact picks up', () => {
  const NEW_SERVER: ArqosConnectResult = { ...RINGING, hasPickupEvent: true };
  const event = { call_id: SID, account_id: 1, conversation_id: 42 };
  const accepted = (callId = SID) =>
    arqosCallHandlers.accepted(store, { ...event, call_id: callId });
  const isActive = () => calls().calls[0]?.isActive;

  it('is unknown to an old server: active once the audio connects, whatever else arrives', async () => {
    await start();
    accepted();
    answer();
    expect(isActive()).toBe(false);
    connectAudio();
    expect(isActive()).toBe(true);
    await wait(120_000);
    expect(isActive()).toBe(true);
    expect(service.terminate).not.toHaveBeenCalled();
  });

  describe('with a server that tells it', () => {
    beforeEach(() => service.connect.mockResolvedValue(NEW_SERVER));

    it('starts the call when the audio was already connected', async () => {
      await start();
      await run(callActions.toggleMute());
      answer();
      connectAudio();
      await wait(30_000);
      expect(calls().calls[0]).toMatchObject({ isActive: false });
      expect(calls().calls[0].activeSince).toBeUndefined();
      engine.setMuted.mockClear();
      accepted();
      expect(calls().calls[0]).toMatchObject({ isActive: true, activeSince: Date.now() });
      await flush();
      expect(engine.setMuted).toHaveBeenLastCalledWith(true);
      await wait(120_000);
      expect(isActive()).toBe(true);
      expect(showToast).not.toHaveBeenCalled();
      expect(service.terminate).not.toHaveBeenCalled();
    });

    it('starts the call when the audio connects afterwards', async () => {
      await start();
      answer();
      accepted();
      expect(isActive()).toBe(false);
      await wait(5_000);
      connectAudio();
      expect(calls().calls[0]).toMatchObject({ isActive: true, activeSince: Date.now() });
      await wait(120_000);
      expect(isActive()).toBe(true);
      expect(service.terminate).not.toHaveBeenCalled();
    });

    it('counts when it overtakes the response of connect', async () => {
      const response = deferred<ArqosConnectResult>();
      service.connect.mockReturnValueOnce(response.promise);
      const starting = start();
      await flush();
      answer();
      accepted();
      response.resolve(NEW_SERVER);
      await starting;
      expect(isActive()).toBe(false);
      connectAudio();
      expect(isActive()).toBe(true);
    });

    it('counts once', async () => {
      await start();
      answer();
      accepted();
      await wait(15_000);
      // Neither restarts the limit on the audio nor the timer.
      accepted();
      connectAudio();
      const since = calls().calls[0].activeSince;
      await wait(3_000);
      accepted();
      expect(calls().calls[0].activeSince).toBe(since);
      await wait(60_000);
      expect(isActive()).toBe(true);
    });

    it('is ignored for a call that this device did not place', async () => {
      accepted('wacid.web');
      await start();
      answer();
      connectAudio();
      accepted('wacid.web');
      expect(calls().calls).toHaveLength(1);
      expect(isActive()).toBe(false);
    });

    it('is ignored once the call is over here, also for the next call', async () => {
      await start();
      answer();
      connectAudio();
      await run(callActions.rejectIncomingCall(SID));
      accepted();
      expect(calls().calls).toEqual([]);
      service.connect.mockResolvedValueOnce({ ...NEW_SERVER, callId: 'wacid.2' });
      await start();
      answer({ call_id: 'wacid.2' });
      connectAudio();
      accepted();
      expect(isActive()).toBe(false);
      // The limits of the first call are gone too.
      await wait(59_999);
      expect(calls().calls).toHaveLength(1);
      await wait(1);
      expect(service.terminate.mock.calls).toEqual([
        [7, SID, 1],
        [7, 'wacid.2', 1],
      ]);
      expect(showToast.mock.calls).toEqual([[text('NO_ANSWER')]]);
    });

    it('ends the call when it does not come in 60 seconds, even with audio', async () => {
      await start();
      await wait(10_000);
      answer();
      connectAudio();
      await wait(49_999);
      expect(service.terminate).not.toHaveBeenCalled();
      await wait(1);
      expectTerminated();
      expectIdle();
      expect(showToast.mock.calls).toEqual([[text('NO_ANSWER')]]);
    });

    it('is still limited to 60 seconds when the answer comes late', async () => {
      await start();
      await wait(50_000);
      answer();
      await wait(10_000);
      expectTerminated();
      expect(showToast.mock.calls).toEqual([[text('NO_ANSWER')]]);
    });

    it.each([
      ['before the answer', () => accepted(), () => answer()],
      ['after the answer', () => answer(), () => accepted()],
    ])('gives the audio 20 seconds when it comes %s', async (_, first, second) => {
      await start();
      first();
      await wait(5_000);
      second();
      await wait(14_999);
      expect(calls().calls).toHaveLength(1);
      await wait(1);
      expectTerminated();
      expectIdle();
      expect(showToast.mock.calls).toEqual([[text('CONNECT_FAILED')]]);
    });

    it('gives the audio 20 seconds when no answer ever comes', async () => {
      await start();
      await wait(50_000);
      accepted();
      await wait(19_999);
      expect(calls().calls).toHaveLength(1);
      await wait(1);
      expectTerminated();
      expect(showToast.mock.calls).toEqual([[text('CONNECT_FAILED')]]);
    });

    it('keeps the limit on the audio while the phone rings', async () => {
      await start();
      answer();
      await wait(20_000);
      expectTerminated();
      expect(showToast.mock.calls).toEqual([[text('CONNECT_FAILED')]]);
    });

    it('may never come: the contact refuses', async () => {
      await start();
      answer();
      connectAudio();
      terminated();
      expectIdle();
      accepted();
      await wait(60_000);
      expect(showToast.mock.calls).toEqual([[text('ENDED')]]);
      expect(service.terminate).not.toHaveBeenCalled();
    });

    it('may never come: the user gives up', async () => {
      await start();
      answer();
      connectAudio();
      await systemCall.end(store, calls().calls[0]);
      await wait(60_000);
      expectTerminated();
      expectIdle();
      expect(showToast).not.toHaveBeenCalled();
    });

    it('may never come: the connection is lost', async () => {
      await start();
      answer();
      connectAudio();
      engine.hasConnectionFailed.mockReturnValue(true);
      loseConnection();
      await wait(60_000);
      expectTerminated();
      expectIdle();
      expect(showToast.mock.calls).toEqual([[text('CONNECT_FAILED')]]);
    });

    describe('when its event is lost', () => {
      const PICKED_UP = { ...PLACED, call_status: 'in-progress' };
      const ringWithAudio = async () => {
        await start();
        answer();
        connectAudio();
        await flush();
      };

      it('is found in the conversation, asked every 4 seconds once the audio connects', async () => {
        await start();
        await wait(10_000);
        answer();
        await wait(5_000);
        expect(service.callState).not.toHaveBeenCalled();
        connectAudio();
        await flush();
        expect(service.callState.mock.calls).toEqual([[42, 1]]);
        service.callState.mockResolvedValue(PICKED_UP);
        await wait(3_999);
        expect(service.callState).toHaveBeenCalledTimes(1);
        expect(isActive()).toBe(false);
        await wait(1);
        expect(calls().calls[0]).toMatchObject({ isActive: true, activeSince: Date.now() });
        await wait(120_000);
        expect(service.callState).toHaveBeenCalledTimes(2);
        expect(isActive()).toBe(true);
        expect(service.terminate).not.toHaveBeenCalled();
      });

      it.each([
        ['another call', { ...PICKED_UP, call_sid: 'wacid.other' }],
        ['a call that still rings', PLACED],
      ])('is not taken from %s', async (_, state) => {
        service.callState.mockResolvedValue(state);
        await ringWithAudio();
        await wait(4_000);
        expect(service.callState).toHaveBeenCalledTimes(2);
        expect(isActive()).toBe(false);
      });

      it('is asked again after a failure, one request at a time', async () => {
        const slow = deferred<typeof PLACED>();
        service.callState.mockReturnValueOnce(slow.promise);
        await ringWithAudio();
        await wait(4_000);
        await wait(4_000);
        expect(service.callState).toHaveBeenCalledTimes(1);
        slow.reject(new Error('Network Error'));
        await flush();
        expect(isActive()).toBe(false);
        service.callState.mockResolvedValue(PICKED_UP);
        await wait(4_000);
        expect(isActive()).toBe(true);
      });

      it('is asked at once when the socket reconnects, also before the audio connects', async () => {
        service.callState.mockResolvedValue(PICKED_UP);
        checkOutboundPickup(store);
        expect(service.callState).not.toHaveBeenCalled();
        await start();
        checkOutboundPickup(store);
        await flush();
        expect(service.callState).toHaveBeenCalledTimes(1);
        expect(isActive()).toBe(false);
        checkOutboundPickup(store);
        expect(service.callState).toHaveBeenCalledTimes(1);
        connectAudio();
        expect(isActive()).toBe(true);
      });

      it('is asked a last time before the call ends unanswered', async () => {
        await start();
        await wait(59_999);
        service.callState.mockResolvedValue(PICKED_UP);
        await wait(1);
        expect(service.callState).toHaveBeenCalledTimes(1);
        expect(service.terminate).not.toHaveBeenCalled();
        connectAudio();
        expect(isActive()).toBe(true);
        await wait(120_000);
        expect(isActive()).toBe(true);
        expect(showToast).not.toHaveBeenCalled();
      });

      it('is asked anew at the limit when an earlier request is still open', async () => {
        await ringWithAudio();
        await wait(55_000);
        const slow = deferred<typeof PLACED>();
        service.callState.mockReturnValueOnce(slow.promise);
        await wait(4_000);
        service.callState.mockResolvedValue(PICKED_UP);
        await wait(1_000);
        slow.resolve(PLACED);
        await flush();
        expect(isActive()).toBe(true);
        expect(service.terminate).not.toHaveBeenCalled();
      });

      it.each([
        ['shows it still ringing', () => service.callState.mockResolvedValue(PLACED)],
        ['fails', () => service.callState.mockRejectedValue(new Error('Network Error'))],
      ])('and the call ends when that last request %s', async (_, prepare) => {
        await ringWithAudio();
        await wait(59_999);
        prepare();
        await wait(1);
        expectTerminated();
        expectIdle();
        expect(showToast.mock.calls).toEqual([[text('NO_ANSWER')]]);
      });

      it.each([
        ['the user ends the call', () => run(callActions.rejectIncomingCall(SID)), []],
        ['the event arrives', () => accepted(), []],
        ['the contact ends the call', () => terminated(), [[text('ENDED')]]],
      ])('leaves the outcome alone when %s during the last request', async (_, act, notices) => {
        await ringWithAudio();
        await wait(59_999);
        const last = deferred<typeof PLACED>();
        service.callState.mockReturnValue(last.promise);
        await wait(1);
        act();
        await flush();
        const terminations = service.terminate.mock.calls.length;
        const before = calls();
        last.resolve(PLACED);
        await flush();
        expect(calls()).toEqual(before);
        expect(service.terminate).toHaveBeenCalledTimes(terminations);
        expect(showToast.mock.calls).toEqual(notices);
      });

      it('is not asked of an old server', async () => {
        service.connect.mockResolvedValue(RINGING);
        await start();
        checkOutboundPickup(store);
        await wait(59_999);
        await wait(1);
        expectTerminated();
        expect(service.callState).not.toHaveBeenCalled();
      });

      it.each([
        ['the user ends the call', () => run(callActions.rejectIncomingCall(SID))],
        ['the contact ends the call', () => terminated()],
        ['the event arrives', () => accepted()],
        ['the user logs out', () => store.dispatch({ type: 'auth/logout' })],
      ])('is not asked any more once %s', async (_, act) => {
        await ringWithAudio();
        await act();
        await flush();
        service.callState.mockClear();
        await wait(4_000);
        await wait(60_000);
        expect(service.callState).not.toHaveBeenCalled();
      });

      it('never touches the next call when it is found late', async () => {
        const late = deferred<typeof PLACED>();
        service.callState.mockReturnValueOnce(late.promise);
        await ringWithAudio();
        await run(callActions.rejectIncomingCall(SID));
        service.connect.mockResolvedValueOnce({ ...NEW_SERVER, callId: 'wacid.2' });
        await start();
        answer({ call_id: 'wacid.2' });
        connectAudio();
        await flush();
        // The open request of the first call does not hold back this one's.
        expect(service.callState).toHaveBeenCalledTimes(2);
        late.resolve(PICKED_UP);
        await flush();
        expect(calls().calls).toEqual([
          expect.objectContaining({ callSid: 'wacid.2', isActive: false }),
        ]);
        await run(callActions.rejectIncomingCall('wacid.2'));
      });
    });

    it('is not mistaken for the phone ringing', async () => {
      await start();
      answer();
      connectAudio();
      const before = calls();
      arqosCallHandlers.ringing(event);
      expect(calls()).toEqual(before);
    });
  });
});

describe('ended by the contact', () => {
  it('says so when the event overtakes the response of connect', async () => {
    const response = deferred<ArqosConnectResult>();
    service.connect.mockReturnValueOnce(response.promise);
    const starting = start();
    await flush();
    terminated();
    response.resolve(RINGING);
    await expect(starting).resolves.toBe('cancelled');
    expectIdle();
    expect(showToast.mock.calls).toEqual([[text('ENDED')]]);
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it.each([
    ['while it rings, with a notice', false, [[text('ENDED')]]],
    ['once connected, without one', true, []],
  ])('%s', async (_, connected, notices) => {
    await start();
    if (connected) {
      answer();
      connectAudio();
    }
    terminated();
    expectIdle();
    expect(showToast.mock.calls).toEqual(notices);
    await wait(60_000);
    expect(showToast.mock.calls).toEqual(notices);
    expect(service.terminate).not.toHaveBeenCalled();
  });
});

describe('every way to end it here sends terminate, never pass', () => {
  const attachIos = (pending: SystemCall[] = []) => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    native.getPendingCalls.mockReturnValue(pending);
    systemCall.adoptPendingCalls(store);
    detachSystem = systemCall.attach(store);
    const listener = native.addListener.mock.calls
      .filter(([event]) => event === 'onCallKitAction')
      .pop()![1];
    return (event: CallKitActionEvent) => listener(event);
  };
  // What CallKit knows of a call made here: nothing of the Arqos fields.
  const reported: SystemCall = {
    uuid: 'uuid',
    callSid: SID,
    provider: 'whatsapp',
    displayName: 'Ana',
    handle: '+5511999990000',
    outgoing: true,
    answered: false,
    inboxId: 7,
    accountId: 1,
  };
  const call = () => calls().calls[0];

  it.each([
    ['the red button', () => systemCall.end(store, call())],
    ['a decline', () => run(callActions.rejectIncomingCall(SID))],
    ['the release for another call', () => run(callActions.releaseLocalCall('another'))],
    ['the end of all local calls', () => run(callActions.endLocalCalls())],
    ['a refused answer', async () => void (await run(callActions.joinCall(SID)))],
  ])('%s, before it connects', async (name, end) => {
    await start();
    await end();
    await flush();
    if (name === 'a refused answer') {
      // An outbound call cannot be answered: nothing changes.
      expect(calls().calls).toHaveLength(1);
      expect(engine.createAnswer).not.toHaveBeenCalled();
      await run(callActions.rejectIncomingCall(SID));
    }
    expectTerminated();
    expectIdle();
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each([['the red button'], ['a decline']])('%s, once connected', async name => {
    await start();
    answer();
    connectAudio();
    if (name === 'a decline') await run(callActions.rejectIncomingCall(SID));
    else await systemCall.end(store, call());
    await flush();
    expectTerminated();
    expectIdle();
  });

  it('an inbound call answered while it rings', async () => {
    await start();
    arqosCallHandlers.incoming(store, incoming);
    await run(callActions.joinCall('wacid.in'));
    connectAudio();
    expectTerminated();
    expect(service.terminate.mock.invocationCallOrder[0]).toBeLessThan(
      service.preAccept.mock.invocationCallOrder[0],
    );
    expect(calls()).toMatchObject({ localCallSid: 'wacid.in' });
    expect(calls().calls).toEqual([
      expect.objectContaining({ callSid: 'wacid.in', isActive: true }),
    ]);
    await wait(60_000);
    expect(calls().calls).toHaveLength(1);
    expectTerminated();
    await run(callActions.endCall());
  });

  it('an inbound call answered while it is placed', async () => {
    const response = deferred<ArqosConnectResult>();
    service.connect.mockReturnValueOnce(response.promise);
    const starting = start();
    await flush();
    arqosCallHandlers.incoming(store, incoming);
    await run(callActions.joinCall('wacid.in'));
    engine.hangup.mockClear();
    response.resolve(RINGING);
    await expect(starting).resolves.toBe('cancelled');
    expectTerminated();
    // The audio now belongs to the other call.
    expect(engine.hangup).not.toHaveBeenCalled();
    expect(calls().calls).toEqual([
      expect.objectContaining({ callSid: 'wacid.in', isActive: true }),
    ]);
    await run(callActions.endCall());
  });

  it('a connection lost before it was ever active', async () => {
    await start();
    answer();
    engine.hasConnectionFailed.mockReturnValue(true);
    loseConnection();
    await flush();
    expectTerminated();
    expectIdle();
    expect(showToast.mock.calls).toEqual([[text('CONNECT_FAILED')]]);
  });

  it('a connection lost during the call', async () => {
    await start();
    answer();
    connectAudio();
    loseConnection();
    await flush();
    expectTerminated();
    expectIdle();
  });

  it.each([[false], [true]])('the system screen (connected: %p)', async connected => {
    const callKit = attachIos();
    await start();
    run(setSystemUuid({ callSid: SID, systemUuid: 'uuid' }));
    if (connected) {
      answer();
      connectAudio();
    }
    callKit({ ...reported, answered: connected, type: 'end' });
    await flush();
    expectTerminated();
    expectIdle();
  });

  it('the system screen, for a call the app lost', async () => {
    const callKit = attachIos();
    callKit({ ...reported, type: 'end' });
    await flush();
    expectTerminated();
  });

  it('a restart of JavaScript, which lost its audio', async () => {
    attachIos([reported]);
    await flush();
    expect(native.callKitEndCall).toHaveBeenCalledWith('uuid', 'failed');
    expectTerminated();
    expect(calls().calls).toEqual([]);
  });

  it('but the system reporting a call that is still here only links it', async () => {
    await start();
    attachIos([reported]);
    await flush();
    expect(calls().calls).toEqual([
      expect.objectContaining({ callSid: SID, systemUuid: 'uuid', callDirection: 'outbound' }),
    ]);
    expect(service.pending).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
  });

  const pendingAction = (name: string) =>
    native.takePendingCallAction.mockReturnValueOnce(
      JSON.stringify({
        action: name,
        callSid: SID,
        provider: 'whatsapp',
        inboxId: 7,
        accountId: 1,
        backend: 'arqos',
        conversationDisplayId: 42,
      }),
    );

  it.each([
    ['in the store', true],
    ['lost by the app', false],
  ])('the Android notification, for a call %s', async (_, known) => {
    if (known) await start();
    service.callState.mockResolvedValueOnce(PLACED);
    pendingAction('end');
    await applyPendingCallAction();
    await flush();
    expectTerminated();
    expect(calls().calls).toEqual([]);
  });

  it.each([
    ['in the store', true],
    ['that already left it', false],
  ])('a queued Android decline, for a call %s', async (_, known) => {
    await start();
    if (!known) {
      run(removeCall(SID));
      run(clearLocalCall(SID));
    }
    pendingAction('decline');
    await applyPendingCallAction();
    await flush();
    expectTerminated();
    expect(calls().calls).toEqual([]);
  });

  it.each([[SID], [undefined]])('the end event of Android (call: %p)', async callSid => {
    await start();
    const listener = native.addListener.mock.calls.find(
      ([event]) => event === 'onNativeCallAction',
    )![1];
    listener({ action: 'end', callSid });
    await flush();
    expectTerminated();
    expectIdle();
  });

  it('the system screen, for a call of an unknown inbox that left the store', async () => {
    const callKit = attachIos();
    await start();
    run(removeCall(SID));
    run(clearLocalCall(SID));
    callKit({ ...reported, accountId: 2, type: 'end' });
    await flush();
    expectTerminated();
  });

  it('but an unknown call that cannot be told from an upstream one is left alone', async () => {
    const callKit = attachIos();
    callKit({ ...reported, callSid: 'unknown', accountId: 2, type: 'end' });
    await flush();
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it('and the end of an inbound turn does not touch it', async () => {
    await start();
    // Without the audio of this device, only its direction protects it.
    run(clearLocalCall(SID));
    await run(arqosCallActions.expire(SID));
    expect(calls().calls).toHaveLength(1);
    await run(callActions.rejectIncomingCall(SID));
  });
});

describe('the list of calls that ring for the user', () => {
  it.each([
    ['this device placed', () => start()],
    [
      'it does not own',
      async () => {
        run(
          addCall({
            callSid: SID,
            backend: 'arqos',
            callDirection: 'outbound',
            accountId: 1,
            inboxId: 7,
          }),
        );
      },
    ],
  ])('leaves alone an outbound call %s', async (_, prepare) => {
    await prepare();
    const before = calls();
    await wait(5_000);
    await arqosCallSync.syncPending(store);
    expect(calls()).toEqual(before);
    // The server lists it too, with its direction.
    service.pending.mockResolvedValueOnce([
      { ...incoming, call_id: SID, direction: 'outbound' },
      { ...incoming, call_id: 'wacid.web', direction: 'outbound' },
    ]);
    await arqosCallSync.syncPending(store);
    expect(calls()).toEqual(before);
    expect(service.terminate).not.toHaveBeenCalled();
    store.dispatch({ type: 'test/reset' });
  });
});
