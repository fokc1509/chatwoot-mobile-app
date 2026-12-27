import { Alert, AppState, Platform } from 'react-native';

import type { AppDispatch } from '@/store';
import { store } from '@/store';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type {
  ArqosConnectResult,
  ArqosRtcCallState,
  ArqosRtcConfig,
} from '@/services/voice/arqos/arqosCallTypes';
import { RelayUnavailableError } from '@/services/voice/callErrors';
import { callLogger } from '@/services/voice/callLogger';
import { attachCallSessionCore } from '@/services/voice/callSessionCore';
import { systemCall } from '@/services/voice/systemCall';
import {
  setWebrtcConnectedHandler,
  setWebrtcConnectionLostHandler,
  webrtcEngine,
} from '@/services/voice/webrtcEngine';
import { getSubscriptionDeviceId } from '@/utils/subscriptionDeviceId';
import { InboxService } from '@/store/inbox/inboxService';
import { showToast as toast } from '@/utils/toastUtils';

import { arqosCallHandlers } from '../arqosCallHandlers';
import { converterKnown } from '../arqosConverterSlice';
import {
  arqosOutboundActions,
  checkOutboundPickup,
  type StartArqosCallParams,
} from '../arqosOutboundActions';
import { selectArqosCallPermission } from '../arqosPermissionSlice';
import * as wzzOutbound from '../arqosWzzOutbound';
import { createWzzOffer, outboundMedia } from '../arqosWzzOutbound';
import { callActions } from '../callActions';
import { clearActiveCall, clearLocalCall } from '../callSlice';
import { CallService } from '../callService';

jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  const arqosPermissions = require('@/store/call/arqosPermissionSlice').default;
  const arqosConverters = require('@/store/call/arqosConverterSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const inbox = (id: number, provider: string) => ({
    id,
    callingEnabled: true,
    whatsappCallingConfig: { provider },
  });
  const both = { ids: [7, 8], entities: { 7: inbox(7, 'meta'), 8: inbox(8, 'wzz') } };
  const metaOnly = { ids: [7], entities: { 7: inbox(7, 'meta') } };
  const wzzOnly = { ids: [8], entities: { 8: inbox(8, 'wzz') } };
  const user = { id: 1, account_id: 1, accounts: [] };
  const reducer = combineReducers({
    calls,
    arqosPermissions,
    arqosConverters,
    auth: (state: { user: unknown } = { user }, action: { type: string }) =>
      action.type === 'auth/logout' ? { user: null } : state,
    inboxes: (state = both, action: { type: string }) =>
      ({
        'test/metaOnly': metaOnly,
        'test/wzzOnly': wzzOnly,
        'test/noInboxes': { ids: [], entities: {} },
        'inboxes/fetchInboxes/fulfilled': both,
      })[action.type] ?? state,
    // 44 is not loaded.
    conversations: (
      state = {
        ids: [42, 43],
        entities: { 42: { id: 42, inboxId: 8 }, 43: { id: 43, inboxId: 7 } },
      },
    ) => state,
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
jest.mock('@/utils/subscriptionDeviceId', () => ({ getSubscriptionDeviceId: jest.fn() }));
jest.mock('@/store/inbox/inboxService', () => ({ InboxService: { index: jest.fn() } }));
jest.mock('@/services/voice/callerInfo', () => ({
  selectCallerInfo: () => ({ name: 'Ana', phone: '', inboxName: '', avatar: '' }),
}));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: {
    connect: jest.fn(),
    connectRtc: jest.fn(),
    rtcConfig: jest.fn(),
    rtcOffer: jest.fn(),
    rtcStatus: jest.fn(),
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
    replaceConnection: jest.fn(),
    watchConnection: jest.fn(),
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
    getRingingCalls: jest.fn(),
    leaveConference: jest.fn(),
    rejectWhatsappCall: jest.fn(),
    terminateWhatsappCall: jest.fn(),
  },
}));

const SID = 'wzz.out';
const SERVERS = [{ urls: 'turn:turn.test', username: 'u', credential: 'c' }];
const ENABLED: ArqosRtcConfig = { enabled: true, iceServers: SERVERS };
const RINGING: ArqosConnectResult = {
  kind: 'ringing',
  callId: SID,
  inboxId: 8,
  hasPickupEvent: true,
};
const PLACED = {
  call_sid: SID,
  call_direction: 'outbound',
  call_status: 'ringing',
  call_agent_id: 1,
  inbox_id: 8,
};
const text = (key: string) => ({ message: `CONVERSATION.CALLS.ARQOS.${key}` });
const service = ArqosCallService as jest.Mocked<typeof ArqosCallService>;
const engine = webrtcEngine as jest.Mocked<typeof webrtcEngine>;
const showToast = toast as jest.MockedFunction<typeof toast>;
const readDeviceId = getSubscriptionDeviceId as jest.Mock;
const run = store.dispatch as AppDispatch;
const calls = () => store.getState().calls;
const isActive = () => calls().calls[0]?.isActive;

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
const httpError = (status: number, data?: unknown) => ({
  response: { status, data },
  config: { data: 'v=0 secret sdp' },
});
const noResponse = Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
const canceled = Object.assign(new Error('canceled'), { name: 'CanceledError' });

const PARAMS: StartArqosCallParams = {
  accountId: 1,
  conversationDisplayId: 42,
  inboxId: 8,
  caller: { name: 'Ana', phone: '+5511999990000' },
};
const start = (overrides: Partial<StartArqosCallParams> = {}) =>
  run(arqosOutboundActions.start({ ...PARAMS, ...overrides })).unwrap();
const ring = async () => {
  await expect(start()).resolves.toBe('ringing');
  await flush();
};
const connectAudio = () => (setWebrtcConnectedHandler as jest.Mock).mock.calls.pop()![0]();
const loseConnection = () =>
  (setWebrtcConnectionLostHandler as jest.Mock).mock.calls.find(([handler]) => handler)![0]();
const EVENT = { call_id: SID, account_id: 1, conversation_id: 42 };
const accepted = () => arqosCallHandlers.accepted(store, EVENT);
const terminated = () =>
  arqosCallHandlers.terminated(store, { ...EVENT, status: 'completed' }, callSid => {
    webrtcEngine.hangup();
    run(clearActiveCall());
    run(clearLocalCall(callSid));
  });
/** What the red button does at each stage. */
const tapEnd = () => {
  const [call] = calls().calls;
  return call ? systemCall.end(store, call) : run(callActions.cancelPlacingCall());
};
const logout = () => store.dispatch({ type: 'auth/logout' });

const expectIdle = () => {
  expect(calls()).toMatchObject({ calls: [], localCallSid: null, placingCall: null });
  expect(engine.hangup).toHaveBeenCalled();
};
const expectTerminated = () => expect(service.terminate.mock.calls).toEqual([[8, SID, 1]]);
const notices = () => showToast.mock.calls.map(([notice]) => notice);

let steps: string[] = [];
let detachCore: () => void;
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate'] });
  jest.clearAllMocks();
  jest.replaceProperty(Platform, 'OS', 'android');
  store.dispatch({ type: 'test/reset' });
  store.dispatch(converterKnown({ accountId: 1, inboxId: 8, enabled: true }));
  steps = [];
  const step =
    <T>(name: string, value: T) =>
    async () => {
      steps.push(name);
      return value;
    };
  const forbidden = (name: string) => () => {
    throw new Error(`${name} must never be sent for this call`);
  };
  service.connect.mockReset().mockImplementation(forbidden('connect'));
  service.pass.mockReset().mockImplementation(forbidden('pass'));
  service.rtcConfig.mockReset().mockImplementation(step('rtcConfig', ENABLED));
  service.connectRtc.mockReset().mockImplementation(step('connectRtc', RINGING));
  service.rtcOffer.mockReset().mockImplementation(step('rtcOffer', 'v=0\r\na=setup:actpass\r\n'));
  service.rtcStatus.mockReset().mockResolvedValue('ringing');
  service.terminate.mockReset().mockResolvedValue(undefined);
  service.callState.mockReset().mockResolvedValue({});
  readDeviceId.mockReset().mockResolvedValue('app:this-phone');
  engine.createOffer.mockReset().mockImplementation(step('createOffer', 'v=0 offer'));
  engine.applyAnswer.mockReset().mockImplementation(step('applyAnswer', undefined));
  engine.hangup.mockReset().mockResolvedValue(undefined);
  engine.hasConnectionFailed.mockReset().mockReturnValue(false);
  detachCore = attachCallSessionCore();
});
afterEach(async () => {
  // Lets every lookup run out, so that none reaches the next test.
  await wait(5_000);
  await wait(10_000);
  await wait(30_000);
  await wait(60_000);
  detachCore();
  jest.useRealTimers();
  expect(service.pass).not.toHaveBeenCalled();
  Object.values(CallService).forEach(request => expect(request).not.toHaveBeenCalled());
  const logged = JSON.stringify((callLogger.debug as jest.Mock).mock.calls);
  expect(logged).not.toMatch(/v=0|turn\.test|5511/);
});

describe('placing a call through ZuckZap', () => {
  it('goes through every step in order, with an offer that needs the relay', async () => {
    const starting = start();
    expect(calls().placingCall).toMatchObject({ backend: 'arqos', accountId: 1, inboxId: 8 });
    await expect(starting).resolves.toBe('ringing');
    await flush();
    expect(steps).toEqual(['rtcConfig', 'createOffer', 'connectRtc', 'rtcOffer', 'applyAnswer']);
    expect(service.rtcConfig).toHaveBeenCalledWith(8, 1);
    expect(engine.createOffer.mock.calls).toEqual([[SERVERS, { requireRelay: true }]]);
    expect(service.connectRtc.mock.calls).toEqual([[42, 1]]);
    expect(service.rtcOffer.mock.calls).toEqual([
      [8, SID, 'v=0 offer', 1, Date.now() + 20_000, expect.any(Function)],
    ]);
    expect(engine.applyAnswer.mock.calls).toEqual([['v=0\r\na=setup:active\r\n']]);
    expect(service.connect).not.toHaveBeenCalled();
    expect(calls()).toMatchObject({ placingCall: null, localCallSid: SID });
    expect(calls().calls).toEqual([
      expect.objectContaining({
        callSid: SID,
        backend: 'arqos',
        media: 'wzz',
        callDirection: 'outbound',
        conversationDisplayId: 42,
        inboxId: 8,
        accountId: 1,
        isActive: false,
      }),
    ]);
    // The TURN credentials never enter the store.
    expect(JSON.stringify(store.getState())).not.toContain('turn.test');
    await tapEnd();
    expectTerminated();
  });

  it.each([
    ['the audio first', connectAudio, accepted],
    ['the pickup first', accepted, connectAudio],
  ])('is active only after both, %s', async (_, first, second) => {
    await ring();
    first();
    await wait(3_000);
    expect(isActive()).toBe(false);
    second();
    expect(calls().calls[0]).toMatchObject({ isActive: true, activeSince: Date.now() });
    await wait(120_000);
    expect(isActive()).toBe(true);
    expect(notices()).toEqual([]);
    expect(service.terminate).not.toHaveBeenCalled();
    await tapEnd();
    expectTerminated();
    expectIdle();
  });

  it('does not take the audio for the pickup when the server does not announce the event', async () => {
    service.connectRtc.mockResolvedValue({ kind: 'ringing', callId: SID, inboxId: 8 });
    await ring();
    connectAudio();
    expect(isActive()).toBe(false);
    accepted();
    expect(isActive()).toBe(true);
  });

  it('keeps a pickup that overtakes the response of connect', async () => {
    const response = deferred<ArqosConnectResult>();
    service.connectRtc.mockReturnValueOnce(response.promise);
    const starting = start();
    await flush();
    accepted();
    response.resolve(RINGING);
    await starting;
    await flush();
    expect(isActive()).toBe(false);
    connectAudio();
    expect(isActive()).toBe(true);
  });

  it('keeps a pickup that overtakes the response of rtc_offer', async () => {
    const response = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(response.promise);
    await ring();
    accepted();
    expect(isActive()).toBe(false);
    response.resolve('v=0 answer');
    await flush();
    expect(engine.applyAnswer).toHaveBeenCalledTimes(1);
    connectAudio();
    expect(isActive()).toBe(true);
  });

  it('watches the connection of the call once the contact rings', async () => {
    const response = deferred<ArqosConnectResult>();
    service.connectRtc.mockReturnValueOnce(response.promise);
    const starting = start();
    await flush();
    expect(engine.watchConnection).not.toHaveBeenCalled();
    response.resolve(RINGING);
    await starting;
    expect(engine.watchConnection).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['cancelled', () => run(callActions.cancelPlacingCall())],
    ['already over', () => terminated()],
  ])('does not watch the connection of a call that is %s', async (_, finish) => {
    const response = deferred<ArqosConnectResult>();
    service.connectRtc.mockReturnValueOnce(response.promise);
    const starting = start();
    await flush();
    finish();
    response.resolve(RINGING);
    await expect(starting).resolves.toBe('cancelled');
    expect(engine.watchConnection).not.toHaveBeenCalled();
  });

  it('keeps the mute that the user chose while it rang', async () => {
    await ring();
    await run(callActions.toggleMute());
    engine.setMuted.mockClear();
    accepted();
    connectAudio();
    await flush();
    expect(engine.setMuted).toHaveBeenLastCalledWith(true);
  });
});

describe('a mute tapped before the microphone opens', () => {
  it.each([
    [
      'the inbox lookup',
      () => {
        const held = deferred<{ inbox_id: number }>();
        service.callState.mockReturnValueOnce(held.promise);
        return () => held.resolve({ inbox_id: 8 });
      },
    ],
    [
      'rtcConfig',
      () => {
        const held = deferred<ArqosRtcConfig>();
        service.rtcConfig.mockReturnValueOnce(held.promise);
        return () => held.resolve(ENABLED);
      },
    ],
  ])('reaches the new session before the contact is called: during %s', async (_, hold) => {
    service.callState.mockResolvedValue({ inbox_id: 8 });
    const release = hold();
    engine.setMuted.mockImplementation(async muted => void steps.push(`muted ${muted}`));
    const starting = start({ inboxId: undefined, conversationDisplayId: 44 });
    await flush();
    await run(callActions.toggleMute());
    steps = [];
    release();
    await starting;
    engine.setMuted.mockImplementation(async () => {});
    expect(steps.filter(name => name !== 'rtcConfig').slice(0, 3)).toEqual([
      'createOffer',
      'muted true',
      'connectRtc',
    ]);
  });
});

describe('a call that cannot be placed', () => {
  const expectNotCalled = () => {
    expect(service.connectRtc).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
    expect(calls()).toMatchObject({ calls: [], placingCall: null });
  };

  it.each([
    ['the configuration fails', () => service.rtcConfig.mockRejectedValue(httpError(500)), 0],
    [
      'the converter was turned off',
      () => service.rtcConfig.mockResolvedValue({ enabled: false }),
      0,
    ],
    ['this device has no id', () => readDeviceId.mockRejectedValue(new Error('no id')), 0],
    [
      'there is no relay',
      () => engine.createOffer.mockRejectedValue(new RelayUnavailableError()),
      1,
    ],
  ])('does not ring the contact when %s', async (_, prepare, hangups) => {
    prepare();
    await expect(start()).resolves.toBe('failed');
    expectNotCalled();
    expect(engine.hangup).toHaveBeenCalledTimes(hangups);
    expect(notices()).toEqual([text('OUTBOUND_FAILED')]);
  });

  it('asks for the microphone when it is denied', async () => {
    const { currentState } = AppState;
    Object.assign(AppState, { currentState: 'active' });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    engine.createOffer.mockRejectedValue(
      Object.assign(new Error('denied'), { name: 'MicrophoneDeniedError' }),
    );
    await expect(start()).resolves.toBe('failed');
    Object.assign(AppState, { currentState });
    expect(alert).toHaveBeenCalledTimes(1);
    expectNotCalled();
    expect(notices()).toEqual([]);
  });

  it.each([
    ['422 with a text', httpError(422, { error: 'Linha ocupada.' }), { message: 'Linha ocupada.' }],
    ['422 without one', httpError(422), text('OUTBOUND_FAILED')],
    ['500', httpError(500, { error: 'boom' }), text('OUTBOUND_FAILED')],
    ['404', httpError(404), text('OUTBOUND_FAILED')],
    ['409', httpError(409), text('OUTBOUND_FAILED')],
  ])('shows why connect was refused: %s', async (_, error, notice) => {
    service.connectRtc.mockRejectedValue(error);
    await expect(start()).resolves.toBe('failed');
    expectIdle();
    await wait(60_000);
    expect(notices()).toEqual([notice]);
    expect(service.rtcOffer).not.toHaveBeenCalled();
    expect(service.callState).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it.each([
    [503, 'Todas as linhas estão ocupadas. Tente de novo em instantes.'],
    [502, 'Não foi possível conectar o áudio da ligação. Tente de novo.'],
  ])('only shows the text of a %d: nothing was dialed', async (status, error) => {
    service.connectRtc.mockRejectedValue(httpError(status, { error }));
    await expect(start()).resolves.toBe('failed');
    expectIdle();
    await wait(60_000);
    expect(notices()).toEqual([{ message: error }]);
    expect(service.connectRtc).toHaveBeenCalledTimes(1);
    expect(service.rtcOffer).not.toHaveBeenCalled();
    expect(service.callState).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
    // The user may try again at once.
    service.connectRtc.mockResolvedValueOnce(RINGING);
    await expect(start()).resolves.toBe('ringing');
  });

  it.each([[502], [503]])('shows the usual notice when a %d is an HTML page', async status => {
    service.connectRtc.mockRejectedValue(httpError(status, '<html>Bad gateway</html>'));
    await expect(start()).resolves.toBe('failed');
    expectIdle();
    await wait(60_000);
    expect(notices()).toEqual([text('OUTBOUND_FAILED')]);
    expect(service.connectRtc).toHaveBeenCalledTimes(1);
    expect(service.rtcOffer).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it.each([
    ['has no response', noResponse],
    ['fails with the HTML page of a gateway', httpError(502, '<html>Bad gateway</html>')],
    ['is cut off by the gateway', httpError(504)],
    ['was canceled by an account switch', canceled],
  ])('looks the call up and ends it once when connect %s', async (_, error) => {
    service.connectRtc.mockRejectedValue(error);
    service.callState.mockResolvedValueOnce({}).mockResolvedValue(PLACED);
    await expect(start()).resolves.toBe('failed');
    expect(notices()).toEqual([text('OUTBOUND_FAILED')]);
    await expect(start()).resolves.toBe('busy');
    expect(notices()).toEqual([text('OUTBOUND_FAILED'), text('PREVIOUS_ENDING')]);
    await wait(5_000);
    expectTerminated();
    await wait(60_000);
    expectTerminated();
    expectIdle();
  });

  it.each([
    [
      'a missing permission (401)',
      httpError(401, { error: 'You are not authorized to do this action' }),
      'forbidden',
      [{ message: 'ERRORS.NOT_ALLOWED' }],
    ],
    [
      'a missing permission (403)',
      httpError(403),
      'forbidden',
      [{ message: 'ERRORS.NOT_ALLOWED' }],
    ],
    ['an expired session (401)', httpError(401, { errors: ['Sign in first'] }), 'failed', []],
  ])('tells %s apart', async (_, error, result, expected) => {
    service.connectRtc.mockRejectedValue(error);
    await expect(start()).resolves.toBe(result);
    expectIdle();
    await wait(60_000);
    expect(notices()).toEqual(expected);
    expect(service.callState).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it('takes a permission request as a plain failure', async () => {
    service.connectRtc.mockResolvedValue({ kind: 'permission_required', inboxId: 8 });
    await expect(start()).resolves.toBe('failed');
    expectIdle();
    expect(notices()).toEqual([text('OUTBOUND_FAILED')]);
    expect(selectArqosCallPermission(store.getState(), 1, 42)).toBeUndefined();
  });

  it('ends a call that the server placed through another provider', async () => {
    service.connectRtc.mockResolvedValue({ kind: 'other_provider', callId: SID, inboxId: 8 });
    await expect(start()).resolves.toBe('failed');
    expectTerminated();
    expectIdle();
    expect(service.rtcOffer).not.toHaveBeenCalled();
  });
});

describe('an rtc_offer that fails', () => {
  it.each([
    ['404', httpError(404)],
    ['422', httpError(422, { error: 'device_id' })],
    ['500', httpError(500)],
    ['no response after the repetitions', noResponse],
  ])('ends the call on the server: %s', async (_, error) => {
    service.rtcOffer.mockRejectedValue(error);
    await ring();
    expectTerminated();
    expectIdle();
    expect(notices()).toEqual([text('CONNECT_FAILED')]);
    await wait(60_000);
    expectTerminated();
    expect(notices()).toHaveLength(1);
  });

  it('only closes the call here on a 409: it is over', async () => {
    service.rtcOffer.mockRejectedValue(httpError(409));
    await ring();
    expectIdle();
    // The events of the end may still come, in any order.
    terminated();
    accepted();
    await wait(60_000);
    expect(calls().calls).toEqual([]);
    expect(service.terminate).not.toHaveBeenCalled();
    expect(notices()).toEqual([text('ENDED')]);
  });

  it('ends the call when the answer cannot be applied', async () => {
    engine.applyAnswer.mockRejectedValue(new Error('bad sdp'));
    await ring();
    expectTerminated();
    expectIdle();
    expect(notices()).toEqual([text('CONNECT_FAILED')]);
  });

  it('is repeated only while the call is still placed here', async () => {
    service.rtcOffer.mockReturnValue(new Promise(() => {}));
    await ring();
    const canRetry = service.rtcOffer.mock.calls[0][5]!;
    expect(canRetry()).toBe(true);
    await tapEnd();
    expect(canRetry()).toBe(false);
  });
});

describe('an end during each request', () => {
  type Stage = { hold: () => () => void; isPlaced: boolean };
  const holdConfig = () => {
    const held = deferred<ArqosRtcConfig>();
    service.rtcConfig.mockReturnValueOnce(held.promise);
    return () => held.resolve(ENABLED);
  };
  const holdOffer = () => {
    const held = deferred<string>();
    engine.createOffer.mockReturnValueOnce(held.promise);
    return () => held.resolve('v=0 offer');
  };
  const holdConnect = () => {
    const held = deferred<ArqosConnectResult>();
    service.connectRtc.mockReturnValueOnce(held.promise);
    return () => held.resolve(RINGING);
  };
  const holdRtcOffer = () => {
    const held = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(held.promise);
    return () => held.resolve('v=0 late answer');
  };
  const stages: [string, Stage][] = [
    ['rtcConfig', { hold: holdConfig, isPlaced: false }],
    ['the offer', { hold: holdOffer, isPlaced: false }],
    ['connectRtc', { hold: holdConnect, isPlaced: true }],
    ['rtcOffer', { hold: holdRtcOffer, isPlaced: true }],
  ];

  it.each(stages)('the user ends it during %s', async (_, { hold, isPlaced }) => {
    const release = hold();
    const starting = start();
    await flush();
    const ending = tapEnd();
    await flush();
    release();
    await Promise.all([starting, ending]);
    await wait(60_000);
    expectIdle();
    if (isPlaced) expectTerminated();
    else {
      expect(service.connectRtc).not.toHaveBeenCalled();
      expect(service.terminate).not.toHaveBeenCalled();
    }
    expect(engine.applyAnswer).not.toHaveBeenCalled();
    expect(notices()).toEqual([]);
  });

  it('looks the call up when connect fails unsettled after the user ended it', async () => {
    const held = deferred<ArqosConnectResult>();
    service.connectRtc.mockReturnValueOnce(held.promise);
    service.callState.mockResolvedValueOnce({}).mockResolvedValue(PLACED);
    const starting = start();
    await flush();
    await tapEnd();
    held.reject(noResponse);
    await expect(starting).resolves.toBe('cancelled');
    await wait(5_000);
    expectTerminated();
    await wait(10_000);
    await wait(60_000);
    expectTerminated();
    expectIdle();
    expect(notices()).toEqual([]);
  });

  it('places nothing when the user ends it while an earlier call is still being ended', async () => {
    await ring();
    const held = deferred();
    service.terminate.mockReturnValueOnce(held.promise);
    const ending = tapEnd();
    await flush();
    const starting = start();
    await flush();
    expect(engine.createOffer).toHaveBeenCalledTimes(2);
    expect(service.connectRtc).toHaveBeenCalledTimes(1);
    await tapEnd();
    held.resolve();
    await expect(starting).resolves.toBe('cancelled');
    await ending;
    await wait(60_000);
    expect(service.connectRtc).toHaveBeenCalledTimes(1);
    expectTerminated();
    expectIdle();
    expect(notices()).toEqual([]);
  });

  it('does not open the microphone after an end during rtcConfig', async () => {
    const release = holdConfig();
    const starting = start();
    await flush();
    await tapEnd();
    release();
    await expect(starting).resolves.toBe('cancelled');
    expect(engine.createOffer).not.toHaveBeenCalled();
  });

  it.each(stages)('the user logs out during %s', async (_, { hold }) => {
    const release = hold();
    const starting = start();
    await flush();
    logout();
    release();
    await starting;
    await wait(60_000);
    expectIdle();
    // The session that could end it is gone; the logout of the app ends the call before.
    expect(service.terminate).not.toHaveBeenCalled();
    expect(service.callState).not.toHaveBeenCalled();
    expect(engine.applyAnswer).not.toHaveBeenCalled();
    expect(notices()).toEqual([]);
  });

  it.each(stages)('the app ends its calls to log out during %s', async (_, stage) => {
    const release = stage.hold();
    const starting = start();
    await flush();
    const ending = run(callActions.endLocalCalls());
    await flush();
    release();
    await Promise.all([starting, ending]);
    logout();
    await wait(60_000);
    expectIdle();
    expect(service.terminate).toHaveBeenCalledTimes(stage.isPlaced ? 1 : 0);
    expect(engine.applyAnswer).not.toHaveBeenCalled();
  });

  it.each([
    ['connectRtc', holdConnect],
    ['rtcOffer', holdRtcOffer],
  ])('the contact ends it during %s, and a late pickup changes nothing', async (_, hold) => {
    const release = hold();
    const starting = start();
    await flush();
    terminated();
    accepted();
    release();
    await starting;
    await wait(60_000);
    expectIdle();
    expect(service.terminate).not.toHaveBeenCalled();
    expect(engine.applyAnswer).not.toHaveBeenCalled();
    expect(notices()).toEqual([text('ENDED')]);
  });

  it('a late answer does not reach the next call', async () => {
    const release = holdRtcOffer();
    await start();
    await tapEnd();
    const next = holdRtcOffer();
    service.connectRtc.mockResolvedValueOnce({ ...RINGING, callId: 'wzz.2' } as ArqosConnectResult);
    await start();
    release();
    await flush();
    expect(engine.applyAnswer).not.toHaveBeenCalled();
    next();
    await flush();
    expect(engine.applyAnswer).toHaveBeenCalledTimes(1);
    expect(calls().calls).toEqual([expect.objectContaining({ callSid: 'wzz.2' })]);
  });
});

describe('the limits', () => {
  it.each([
    ['rtc_offer is still open', () => service.rtcOffer.mockReturnValue(new Promise(() => {}))],
    ['the audio does not connect', () => {}],
    ['the contact picked up in the meantime', () => setTimeout(accepted, 10_000)],
  ])('gives the audio 20 seconds from the offer: %s', async (_, prepare) => {
    prepare();
    await ring();
    await wait(19_999);
    expect(service.terminate).not.toHaveBeenCalled();
    await wait(1);
    expectTerminated();
    expectIdle();
    expect(notices()).toEqual([text('CONNECT_FAILED')]);
  });

  it('ends an unanswered call after 60 seconds', async () => {
    await ring();
    connectAudio();
    await wait(59_999);
    expect(service.terminate).not.toHaveBeenCalled();
    await wait(1);
    expectTerminated();
    expectIdle();
    expect(notices()).toEqual([text('NO_ANSWER')]);
  });

  it('ends the call when its connection is lost', async () => {
    await ring();
    engine.hasConnectionFailed.mockReturnValue(true);
    loseConnection();
    await flush();
    expectTerminated();
    expectIdle();
    expect(notices()).toEqual([text('CONNECT_FAILED')]);
  });
});

describe('a pickup whose event is lost', () => {
  const ringWithAudio = async () => {
    await ring();
    connectAudio();
    await flush();
  };

  it('is found in the call state, asked every 4 seconds', async () => {
    await ringWithAudio();
    expect(service.rtcStatus.mock.calls).toEqual([[8, SID, 1]]);
    await wait(3_999);
    expect(service.rtcStatus).toHaveBeenCalledTimes(1);
    service.rtcStatus.mockResolvedValue('active');
    await wait(1);
    expect(calls().calls[0]).toMatchObject({ isActive: true, activeSince: Date.now() });
    await wait(120_000);
    expect(service.rtcStatus).toHaveBeenCalledTimes(2);
    expect(service.callState).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it.each<ArqosRtcCallState>(['calling', 'ringing', 'connecting'])(
    'is not taken from the state %s',
    async state => {
      service.rtcStatus.mockResolvedValue(state);
      await ringWithAudio();
      await wait(4_000);
      expect(isActive()).toBe(false);
    },
  );

  it('is asked one request at a time, and again after a failure', async () => {
    const slow = deferred<ArqosRtcCallState>();
    service.rtcStatus.mockReturnValueOnce(slow.promise);
    await ringWithAudio();
    await wait(4_000);
    await wait(4_000);
    expect(service.rtcStatus).toHaveBeenCalledTimes(1);
    slow.reject(noResponse);
    await flush();
    service.rtcStatus.mockResolvedValue('active');
    await wait(4_000);
    expect(isActive()).toBe(true);
  });

  it('is asked at once when the socket reconnects', async () => {
    await ring();
    service.rtcStatus.mockResolvedValue('active');
    await checkOutboundPickup(store);
    expect(isActive()).toBe(false);
    connectAudio();
    expect(isActive()).toBe(true);
  });

  it('is asked a last time before the call ends unanswered', async () => {
    await ringWithAudio();
    await wait(59_999);
    service.rtcStatus.mockResolvedValue('active');
    await wait(1);
    expect(isActive()).toBe(true);
    expect(service.terminate).not.toHaveBeenCalled();
  });

  it('is not asked before the converter answered the offer, as the call may seem over', async () => {
    const answer = deferred<string>();
    service.rtcOffer.mockReturnValueOnce(answer.promise);
    service.rtcStatus.mockResolvedValue('ended');
    await ring();
    await checkOutboundPickup(store);
    expect(service.rtcStatus).not.toHaveBeenCalled();
    expect(calls().calls).toHaveLength(1);
    service.rtcStatus.mockResolvedValue('active');
    answer.resolve('v=0 answer');
    await flush();
    await checkOutboundPickup(store);
    expect(service.rtcStatus).toHaveBeenCalledTimes(1);
    connectAudio();
    expect(isActive()).toBe(true);
  });

  it('closes the call at once, and ends it to be sure, when the state says it is over', async () => {
    await ringWithAudio();
    service.rtcStatus.mockResolvedValue('ended');
    const request = deferred();
    service.terminate.mockReturnValueOnce(request.promise);
    await wait(4_000);
    expectIdle();
    request.resolve();
    terminated();
    accepted();
    await wait(60_000);
    expect(calls().calls).toEqual([]);
    expectTerminated();
    expect(notices()).toEqual([text('ENDED')]);
  });

  it('does not touch the next call when the end is found late', async () => {
    const late = deferred<ArqosRtcCallState>();
    service.rtcStatus.mockReturnValueOnce(late.promise);
    await ringWithAudio();
    await tapEnd();
    service.connectRtc.mockResolvedValueOnce({ ...RINGING, callId: 'wzz.2' } as ArqosConnectResult);
    await ring();
    late.resolve('ended');
    await flush();
    expect(calls().calls).toEqual([expect.objectContaining({ callSid: 'wzz.2' })]);
    // Only the end tapped by the user.
    expectTerminated();
    expect(notices()).toEqual([]);
  });
});

describe('outboundMedia', () => {
  it('leaves nothing behind when it throws', async () => {
    const find = jest.spyOn(wzzOutbound, 'outboundMedia').mockImplementation(() => {
      throw new Error('broken');
    });
    await expect(start()).rejects.toMatchObject({ message: 'broken' });
    find.mockRestore();
    expect(calls().placingCall).toBeNull();
  });

  const find = (params: Partial<StartArqosCallParams>) =>
    outboundMedia(
      { ...PARAMS, inboxId: undefined, ...params },
      { dispatch: run, getState: store.getState },
    );
  const WZZ = { kind: 'wzz', inboxId: 8 };
  const META = { kind: 'meta' };
  const UNAVAILABLE = { kind: 'unavailable' };

  it('finds the inbox by the parameter, then by the conversation in the store', () => {
    expect(find({ inboxId: 8, conversationDisplayId: 43 })).toEqual(WZZ);
    expect(find({ inboxId: 7 })).toEqual(META);
    expect(find({ conversationDisplayId: 42 })).toEqual(WZZ);
    expect(find({ conversationDisplayId: 43 })).toEqual(META);
    expect(service.callState).not.toHaveBeenCalled();
  });

  it.each([
    ['of the converter', 8, WZZ],
    ['of Meta', 7, META],
    ['that the app does not know', 99, UNAVAILABLE],
    ['missing', undefined, UNAVAILABLE],
  ])('asks the server about a conversation that was not loaded: inbox %s', async (_, id, media) => {
    service.callState.mockResolvedValue({ inbox_id: id });
    await expect(find({ conversationDisplayId: 44 })).resolves.toEqual(media);
    expect(service.callState.mock.calls).toEqual([[44, 1]]);
  });

  it.each([
    ['Meta, as before there was ZuckZap,', 'test/unchanged', META],
    ['nothing, in an account without Meta calls,', 'test/wzzOnly', UNAVAILABLE],
  ])('takes %s when that request fails', async (_, type, media) => {
    store.dispatch({ type });
    service.callState.mockRejectedValue(noResponse);
    await expect(find({ conversationDisplayId: 44 })).resolves.toEqual(media);
  });

  it('asks about a converter that is not known', async () => {
    store.dispatch({ type: 'test/reset' });
    await expect(find({ inboxId: 8 })).resolves.toEqual(WZZ);
    service.rtcConfig.mockResolvedValue({ enabled: false });
    store.dispatch(converterKnown({ accountId: 1, inboxId: 8, enabled: false }));
    await expect(find({ inboxId: 8 })).resolves.toEqual(UNAVAILABLE);
  });

  it('answers at once, without a request, in an account without wzz inboxes', () => {
    store.dispatch({ type: 'test/metaOnly' });
    expect(find({ conversationDisplayId: 44 })).toEqual(META);
    expect(find({ inboxId: 99 })).toEqual(META);
    expect(service.callState).not.toHaveBeenCalled();
    expect(service.rtcConfig).not.toHaveBeenCalled();
    expect(InboxService.index).not.toHaveBeenCalled();
  });

  describe('with an empty list of inboxes, which may just not be loaded', () => {
    const load = InboxService.index as jest.Mock;
    beforeEach(() => {
      load.mockReset().mockResolvedValue({ payload: [] });
      store.dispatch({ type: 'test/noInboxes' });
    });

    it.each([
      [8, WZZ],
      [7, META],
    ])('loads it before it decides: inbox %s', async (inboxId, media) => {
      await expect(find({ inboxId })).resolves.toEqual(media);
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('is unavailable, and calls nobody, when it cannot be loaded', async () => {
      const logError = jest.spyOn(console, 'error').mockImplementation(() => {});
      load.mockRejectedValue(noResponse);
      await expect(start()).resolves.toBe('failed');
      logError.mockRestore();
      expect(service.connectRtc).not.toHaveBeenCalled();
      expect(service.connect).not.toHaveBeenCalled();
      expect(engine.createOffer).not.toHaveBeenCalled();
      expect(notices()).toEqual([text('OUTBOUND_FAILED')]);
    });
  });

  it('places nothing without a converter', async () => {
    store.dispatch(converterKnown({ accountId: 1, inboxId: 8, enabled: false }));
    service.rtcConfig.mockResolvedValue({ enabled: false });
    await expect(start()).resolves.toBe('failed');
    expect(service.connectRtc).not.toHaveBeenCalled();
    expect(service.connect).not.toHaveBeenCalled();
    expect(engine.createOffer).not.toHaveBeenCalled();
    expect(calls().placingCall).toBeNull();
    expect(notices()).toEqual([text('OUTBOUND_FAILED')]);
  });

  it('places nothing after an end during that request', async () => {
    const state = deferred<{ inbox_id: number }>();
    service.callState.mockReturnValueOnce(state.promise);
    const starting = start({ inboxId: undefined, conversationDisplayId: 44 });
    await tapEnd();
    state.resolve({ inbox_id: 8 });
    await expect(starting).resolves.toBe('cancelled');
    expect(service.connectRtc).not.toHaveBeenCalled();
    expect(engine.createOffer).not.toHaveBeenCalled();
    expect(notices()).toEqual([]);
  });

  it.each([
    ['had to be asked for', () => service.callState.mockResolvedValue({ inbox_id: 7 })],
    ['could not be asked for', () => service.callState.mockRejectedValue(noResponse)],
  ])('still calls through Meta when the inbox %s', async (_, prepare) => {
    prepare();
    service.connect.mockReset().mockResolvedValue({ kind: 'ringing', callId: SID, inboxId: 7 });
    await expect(start({ inboxId: undefined, conversationDisplayId: 44 })).resolves.toBe('ringing');
    expect(engine.createOffer.mock.calls).toEqual([[undefined]]);
    expect(service.connect.mock.calls).toEqual([[44, 'v=0 offer', 1]]);
    expect(service.connectRtc).not.toHaveBeenCalled();
    expect(calls().calls[0]).not.toHaveProperty('media');
    connectAudio();
    accepted();
    await flush();
    expect(engine.watchConnection).not.toHaveBeenCalled();
    expect(engine.replaceConnection).not.toHaveBeenCalled();
  });
});

describe('createWzzOffer', () => {
  it('returns the offer, or rejects without a converter', async () => {
    await expect(createWzzOffer(8, 1)).resolves.toBe('v=0 offer');
    service.rtcConfig.mockResolvedValue({ enabled: false });
    await expect(createWzzOffer(8, 1)).rejects.toThrow('The inbox has no converter');
  });

  it('goes through the converter of the line it is given', async () => {
    await createWzzOffer(8, 1, { line: 'secondary' });
    expect(service.rtcConfig.mock.calls).toEqual([[8, 1, 'secondary']]);
  });
});
