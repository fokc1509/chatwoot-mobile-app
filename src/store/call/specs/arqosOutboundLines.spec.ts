import { Platform } from 'react-native';

import type { AppDispatch } from '@/store';
import { store } from '@/store';
import en from '@/i18n/en.json';
import ptBR from '@/i18n/pt_BR.json';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type {
  AlternateOffer,
  ArqosConnectResult,
  ArqosPermissionStatus,
  CallLine,
} from '@/services/voice/arqos/arqosCallTypes';
import { callLogger } from '@/services/voice/callLogger';
import { attachCallSessionCore } from '@/services/voice/callSessionCore';
import { actionDrainsSettled } from '@/services/voice/pendingJoins';
import { webrtcEngine } from '@/services/voice/webrtcEngine';
import { InboxService } from '@/store/inbox/inboxService';
import { startLeadCall } from '@/utils/leadCall';
import { showToast as toast } from '@/utils/toastUtils';

import { converterKnown } from '../arqosConverterSlice';
import { arqosOutboundActions, type StartArqosCallParams } from '../arqosOutboundActions';
import { outboundMedia } from '../arqosWzzOutbound';
import * as wzzReconnect from '../arqosWzzReconnect';
import { callActions } from '../callActions';

jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  const arqosPermissions = require('@/store/call/arqosPermissionSlice').default;
  const arqosConverters = require('@/store/call/arqosConverterSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const inbox = (id: number, provider: string, secondary: string | null) => ({
    id,
    callingEnabled: true,
    whatsappCallingConfig: {
      provider,
      secondary: secondary && { provider: secondary, enabled: true },
    },
  });
  const inboxes = {
    ids: [7, 8, 9],
    entities: {
      7: inbox(7, 'meta', 'wzz'),
      8: inbox(8, 'wzz', 'meta'),
      9: inbox(9, 'meta', null),
    },
  };
  // What the server has by the time of a reload: the secondary of inbox 9, and another in 7.
  const changed = {
    ids: [7, 9],
    entities: { 7: inbox(7, 'meta', 'meta'), 9: inbox(9, 'meta', 'wzz') },
  };
  const metaOnly = { ids: [9], entities: { 9: inbox(9, 'meta', null) } };
  const user = { id: 1, account_id: 1, accounts: [] };
  const reducer = combineReducers({
    calls,
    arqosPermissions,
    arqosConverters,
    auth: (state: { user: unknown } = { user }, action: { type: string }) =>
      action.type === 'auth/logout' ? { user: null } : state,
    inboxes: (state = inboxes, action: { type: string; payload?: { payload: unknown } }) =>
      ({
        'test/metaOnly': metaOnly,
        'test/noInboxes': { ids: [], entities: {} },
        // The mocked service returns `true` for inboxes that did change.
        'inboxes/fetchInboxes/fulfilled': action.payload?.payload === true ? changed : state,
      })[action.type] ?? state,
    // 44 is not loaded.
    conversations: (
      state = {
        ids: [42, 43],
        entities: { 42: { id: 42, inboxId: 7 }, 43: { id: 43, inboxId: 8 } },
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
jest.mock('@/utils/subscriptionDeviceId', () => ({
  getSubscriptionDeviceId: jest.fn(async () => 'app:this-phone'),
}));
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
    requestPermission: jest.fn(),
    rtcConfig: jest.fn(),
    forgetMissingConverter: jest.fn(),
    rtcOffer: jest.fn(),
    rtcStatus: jest.fn(),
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

const SID = 'call.out';
const SERVERS = [{ urls: 'turn:turn.test', username: 'u', credential: 'c' }];
const WZZ_OFFER: AlternateOffer = { line: 'secondary', provider: 'wzz' };
const META_OFFER: AlternateOffer = { line: 'secondary', provider: 'meta' };
// Neither holds a call back for long, nor gives a notice of its own.
const RELOAD = { timeout: 8_000, skipGlobalErrorHandler: true };
const GENERIC = { message: 'CONVERSATION.CALLS.ARQOS.OUTBOUND_FAILED' };
const text = (key: string) => ({ message: `CONVERSATION.CALLS.ARQOS.${key}` });
const service = ArqosCallService as jest.Mocked<typeof ArqosCallService>;
const engine = webrtcEngine as jest.Mocked<typeof webrtcEngine>;
const loadInboxes = InboxService.index as jest.Mock;
const showToast = toast as jest.MockedFunction<typeof toast>;
const run = store.dispatch as AppDispatch;
const calls = () => store.getState().calls;
const permissions = () => store.getState().arqosPermissions;
const notices = () => showToast.mock.calls.map(([notice]) => notice);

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
const refusal = (code: string, overrides = {}) =>
  httpError(422, {
    error: 'Texto do servidor.',
    code,
    dialed: false,
    alternate: null,
    ...overrides,
  });
const noResponse = Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
const ringing = (
  line: CallLine,
  provider: 'meta' | 'wzz',
  inboxId: number,
): ArqosConnectResult => ({ kind: 'ringing', callId: SID, inboxId, line, provider });
const permissionRequired = (overrides = {}): ArqosConnectResult => ({
  kind: 'permission_required',
  inboxId: 7,
  line: 'primary',
  requested: true,
  alternate: null,
  ...overrides,
});

const META: StartArqosCallParams = { accountId: 1, conversationDisplayId: 42, inboxId: 7 };
const WZZ: StartArqosCallParams = { accountId: 1, conversationDisplayId: 43, inboxId: 8 };
const start = (params: StartArqosCallParams) => run(arqosOutboundActions.start(params)).unwrap();
const requestPermission = (line: CallLine = 'primary') =>
  run(
    arqosOutboundActions.requestPermission({ accountId: 1, conversationDisplayId: 42, line }),
  ).unwrap();

const expectReleased = () => {
  expect(calls()).toMatchObject({ calls: [], localCallSid: null, placingCall: null });
  expect(engine.hangup).toHaveBeenCalled();
};
/** The next tap reaches the server at once. */
const expectRedialFree = async (params: StartArqosCallParams) => {
  const before = service.connect.mock.calls.length;
  service.connect.mockResolvedValueOnce(
    ringing('primary', params === WZZ ? 'wzz' : 'meta', params.inboxId!),
  );
  await expect(start(params)).resolves.toBe('ringing');
  expect(service.connect).toHaveBeenCalledTimes(before + 1);
};

let detachCore: () => void;
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['setImmediate'] });
  jest.clearAllMocks();
  jest.replaceProperty(Platform, 'OS', 'android');
  store.dispatch({ type: 'test/reset' });
  run(converterKnown({ accountId: 1, inboxId: 7, line: 'secondary', enabled: true }));
  run(converterKnown({ accountId: 1, inboxId: 8, enabled: true }));
  service.connect.mockReset();
  service.requestPermission.mockReset();
  service.rtcConfig.mockReset().mockResolvedValue({ enabled: true, iceServers: SERVERS });
  service.rtcOffer.mockReset().mockResolvedValue('v=0 answer');
  service.rtcStatus.mockReset().mockResolvedValue('ringing');
  service.terminate.mockReset().mockResolvedValue(undefined);
  service.callState.mockReset().mockResolvedValue({});
  loadInboxes.mockReset().mockResolvedValue({ payload: [] });
  engine.createOffer.mockReset().mockResolvedValue('v=0 offer');
  engine.applyAnswer.mockReset().mockResolvedValue(undefined);
  engine.hangup.mockReset().mockResolvedValue(undefined);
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
  const logged = JSON.stringify((callLogger.debug as jest.Mock).mock.calls);
  expect(logged).not.toMatch(/v=0|turn\.test|Texto do servidor/);
});

describe('placing a call through a line', () => {
  it('goes by the primary when no line is asked for', async () => {
    service.connect.mockResolvedValueOnce(ringing('primary', 'meta', 7));
    await expect(start(META)).resolves.toBe('ringing');
    expect(service.connect.mock.calls).toEqual([
      [42, { provider: 'meta', sdp: 'v=0 offer', line: 'primary', accountId: 1 }],
    ]);
    expect(calls().calls[0]).not.toHaveProperty('line');
    expect(service.rtcOffer).not.toHaveBeenCalled();
  });

  it('goes by the primary for a call of the leads queue', async () => {
    service.connect.mockResolvedValueOnce(ringing('primary', 'wzz', 8));
    startLeadCall(run, { accountId: 1, displayId: 43, nome: 'Ana', telefone: '+5511999990000' });
    await flush();
    expect(service.connect.mock.calls).toEqual([
      [43, { provider: 'wzz', line: 'primary', accountId: 1 }],
    ]);
  });

  it('goes by the ZuckZap secondary of a Meta inbox, all through its converter', async () => {
    const watch = jest.spyOn(wzzReconnect, 'watchWzzCall');
    service.connect.mockResolvedValueOnce(ringing('secondary', 'wzz', 7));
    await expect(start({ ...META, line: 'secondary' })).resolves.toBe('ringing');
    await flush();
    expect(service.rtcConfig.mock.calls).toEqual([[7, 1, 'secondary']]);
    expect(engine.createOffer.mock.calls).toEqual([[SERVERS, { requireRelay: true }]]);
    expect(service.connect.mock.calls).toEqual([
      [42, { provider: 'wzz', line: 'secondary', accountId: 1 }],
    ]);
    expect(service.rtcOffer.mock.calls).toEqual([
      [7, SID, 'v=0 offer', 1, expect.any(Number), expect.any(Function)],
    ]);
    expect(calls().calls).toEqual([
      expect.objectContaining({ callSid: SID, inboxId: 7, media: 'wzz', line: 'secondary' }),
    ]);
    expect(watch.mock.calls.map(([{ call }]) => call)).toEqual([
      { callSid: SID, inboxId: 7, accountId: 1, line: 'secondary' },
    ]);
    watch.mockRestore();
  });

  it('goes by the Meta secondary of a ZuckZap inbox, with the offer in connect', async () => {
    service.connect.mockResolvedValueOnce(ringing('secondary', 'meta', 8));
    await expect(start({ ...WZZ, line: 'secondary' })).resolves.toBe('ringing');
    await flush();
    expect(engine.createOffer.mock.calls).toEqual([[undefined]]);
    expect(service.connect.mock.calls).toEqual([
      [43, { provider: 'meta', sdp: 'v=0 offer', line: 'secondary', accountId: 1 }],
    ]);
    expect(service.rtcConfig).not.toHaveBeenCalled();
    expect(service.rtcOffer).not.toHaveBeenCalled();
    expect(engine.watchConnection).not.toHaveBeenCalled();
    expect(calls().calls[0]).toMatchObject({ callSid: SID, line: 'secondary' });
    expect(calls().calls[0]).not.toHaveProperty('media');
  });

  it('does not take the converter of the primary for that of the secondary', async () => {
    store.dispatch({ type: 'test/reset' });
    run(converterKnown({ accountId: 1, inboxId: 7, enabled: true }));
    service.rtcConfig.mockResolvedValue({ enabled: false });
    await expect(start({ ...META, line: 'secondary' })).resolves.toBe('failed');
    expect(service.rtcConfig.mock.calls).toEqual([[7, 1, 'secondary']]);
    expect(service.connect).not.toHaveBeenCalled();
    expect(notices()).toEqual([GENERIC]);
  });

  it('ends a call that the server placed by another line', async () => {
    service.connect.mockResolvedValueOnce({
      kind: 'other_provider',
      callId: 'call.primary',
      inboxId: 7,
    });
    await expect(start({ ...META, line: 'secondary' })).resolves.toBe('failed');
    expectReleased();
    expect(service.terminate.mock.calls).toEqual([[7, 'call.primary', 1]]);
    expect(service.rtcOffer).not.toHaveBeenCalled();
    expect(notices()).toEqual([GENERIC]);
  });
});

describe('outboundMedia of the secondary', () => {
  const find = (params: Partial<StartArqosCallParams>) =>
    outboundMedia(
      { accountId: 1, conversationDisplayId: 42, line: 'secondary', ...params },
      { dispatch: run, getState: store.getState },
    );

  it('follows the provider of that line', () => {
    expect(find({})).toEqual({ kind: 'wzz', inboxId: 7 });
    expect(find({ conversationDisplayId: 43 })).toEqual({ kind: 'meta' });
  });

  it('is unavailable in an inbox without one, even when no inbox is ZuckZap', () => {
    expect(find({ inboxId: 9 })).toEqual({ kind: 'unavailable' });
    store.dispatch({ type: 'test/metaOnly' });
    expect(find({ inboxId: 9 })).toEqual({ kind: 'unavailable' });
    expect(find({ inboxId: 9, line: undefined })).toEqual({ kind: 'meta' });
  });

  it('never guesses Meta when the inbox cannot be asked for', async () => {
    service.callState.mockRejectedValue(noResponse);
    await expect(find({ conversationDisplayId: 44 })).resolves.toEqual({ kind: 'unavailable' });
  });
});

describe('a line that the server offered', () => {
  const NINE: StartArqosCallParams = { accountId: 1, conversationDisplayId: 49, inboxId: 9 };
  const accept = (params: StartArqosCallParams, expectedProvider: 'meta' | 'wzz') =>
    start({ ...params, line: 'secondary', expectedProvider });

  it('is dialed without a reload when the app knows it', async () => {
    service.connect.mockResolvedValueOnce(ringing('secondary', 'wzz', 7));
    await expect(accept(META, 'wzz')).resolves.toBe('ringing');
    expect(loadInboxes).not.toHaveBeenCalled();
    expect(service.callState).not.toHaveBeenCalled();
  });

  it.each<[string, StartArqosCallParams, 'meta' | 'wzz', object]>([
    ['was added meanwhile', NINE, 'wzz', { provider: 'wzz' }],
    ['changed its provider', META, 'meta', { provider: 'meta', sdp: 'v=0 offer' }],
  ])('is dialed after one reload when it %s', async (_, params, provider, sent) => {
    loadInboxes.mockResolvedValueOnce({ payload: true });
    service.connect.mockResolvedValueOnce(ringing('secondary', provider, params.inboxId!));
    await expect(accept(params, provider)).resolves.toBe('ringing');
    expect(loadInboxes.mock.calls).toEqual([[RELOAD]]);
    expect(service.connect.mock.calls).toEqual([
      [params.conversationDisplayId, { ...sent, line: 'secondary', accountId: 1 }],
    ]);
  });

  it.each<[string, StartArqosCallParams, 'meta' | 'wzz', () => void]>([
    ['is still missing', NINE, 'wzz', () => {}],
    ['still has another provider', META, 'meta', () => {}],
    ['cannot be loaded', NINE, 'wzz', () => loadInboxes.mockRejectedValueOnce(noResponse)],
  ])('is not dialed when it %s', async (_, params, provider, prepare) => {
    const logError = jest.spyOn(console, 'error').mockImplementation(() => {});
    prepare();
    await expect(accept(params, provider)).resolves.toBe('failed');
    logError.mockRestore();
    expect(loadInboxes).toHaveBeenCalledTimes(1);
    expect(engine.createOffer).not.toHaveBeenCalled();
    expect(service.connect).not.toHaveBeenCalled();
    expect(calls().placingCall).toBeNull();
    expect(notices()).toEqual([GENERIC]);
  });

  it('loads the inboxes once when none was loaded', async () => {
    store.dispatch({ type: 'test/noInboxes' });
    loadInboxes.mockResolvedValueOnce({ payload: true });
    service.connect.mockResolvedValueOnce(ringing('secondary', 'wzz', 9));
    await expect(accept(NINE, 'wzz')).resolves.toBe('ringing');
    expect(loadInboxes.mock.calls).toEqual([[RELOAD]]);
  });

  it('finds the inbox of a conversation that is not loaded', async () => {
    const queued = { accountId: 1, conversationDisplayId: 44 };
    service.callState.mockResolvedValueOnce({ inbox_id: 7 });
    service.connect.mockResolvedValueOnce(ringing('secondary', 'wzz', 7));
    await expect(accept(queued, 'wzz')).resolves.toBe('ringing');
    expect(loadInboxes).not.toHaveBeenCalled();
  });

  it('is not dialed when that inbox cannot be asked for', async () => {
    service.callState.mockRejectedValueOnce(noResponse);
    const queued = { accountId: 1, conversationDisplayId: 44 };
    await expect(accept(queued, 'wzz')).resolves.toBe('failed');
    expect(service.connect).not.toHaveBeenCalled();
    expect(notices()).toEqual([GENERIC]);
  });

  it('asks again for a converter that was missing before', async () => {
    run(converterKnown({ accountId: 1, inboxId: 7, line: 'secondary', enabled: false }));
    // The service would repeat its earlier answer.
    let isForgotten = false;
    service.forgetMissingConverter.mockImplementationOnce(() => {
      isForgotten = true;
    });
    service.rtcConfig.mockImplementation(async () =>
      isForgotten ? { enabled: true, iceServers: SERVERS } : { enabled: false },
    );
    service.connect.mockResolvedValueOnce(ringing('secondary', 'wzz', 7));
    await expect(accept(META, 'wzz')).resolves.toBe('ringing');
    expect(service.forgetMissingConverter.mock.calls).toEqual([[7, 1, 'secondary']]);
  });

  it('is not dialed when there is still no converter', async () => {
    run(converterKnown({ accountId: 1, inboxId: 7, line: 'secondary', enabled: false }));
    service.rtcConfig.mockResolvedValue({ enabled: false });
    await expect(accept(META, 'wzz')).resolves.toBe('failed');
    expect(service.connect).not.toHaveBeenCalled();
    expect(notices()).toEqual([GENERIC]);
  });

  it('is not dialed when the user gives up during the reload', async () => {
    const loading = deferred<{ payload: unknown }>();
    loadInboxes.mockReturnValueOnce(loading.promise);
    const starting = accept(NINE, 'wzz');
    await flush();
    await run(callActions.cancelPlacingCall());
    loading.resolve({ payload: true });
    await expect(starting).resolves.toBe('cancelled');
    expect(service.connect).not.toHaveBeenCalled();
    expect(notices()).toEqual([]);
  });
});

describe('a 202', () => {
  it('returns the alternate, with nothing shown, waiting or sent', async () => {
    service.connect.mockResolvedValueOnce(
      permissionRequired({ requested: false, alternate: WZZ_OFFER }),
    );
    await expect(start(META)).resolves.toEqual({
      status: 'alternate_offered',
      reason: 'permission_required',
      alternate: WZZ_OFFER,
    });
    expectReleased();
    expect(permissions()).toEqual({});
    expect(notices()).toEqual([]);
    await wait(60_000);
    expect(service.callState).not.toHaveBeenCalled();
    expect(service.terminate).not.toHaveBeenCalled();
    expect(service.requestPermission).not.toHaveBeenCalled();
    expect(service.connect).toHaveBeenCalledTimes(1);
  });

  it('lets the alternate be dialed as soon as the result arrives', async () => {
    service.connect
      .mockResolvedValueOnce(permissionRequired({ requested: false, alternate: WZZ_OFFER }))
      .mockResolvedValueOnce(ringing('secondary', 'wzz', 7));
    await start(META);
    await expect(start({ ...META, line: 'secondary' })).resolves.toBe('ringing');
  });

  it.each<[CallLine, StartArqosCallParams, object]>([
    ['primary', META, { '1:42': 'waiting' }],
    ['secondary', WZZ, { '1:43:secondary': 'waiting' }],
  ])('waits for the contact, by the %s that asked them', async (line, params, expected) => {
    service.connect.mockResolvedValueOnce(permissionRequired({ line }));
    await expect(start({ ...params, line })).resolves.toBe('permission_required');
    expectReleased();
    expect(permissions()).toEqual(expected);
    expect(notices()).toEqual([text('PERMISSION_REQUESTED')]);
  });

  it.each<[CallLine, StartArqosCallParams, object]>([
    ['primary', META, { '1:42': 'waiting' }],
    ['secondary', WZZ, { '1:43:secondary': 'waiting' }],
  ])('waits by the %s when a request was already sent recently', async (line, params, expected) => {
    service.connect.mockResolvedValueOnce(
      permissionRequired({ line, requested: false, permissionError: 'permission_rate_limited' }),
    );
    await expect(start({ ...params, line })).resolves.toBe('failed');
    expectReleased();
    expect(permissions()).toEqual(expected);
    expect(notices()).toEqual([text('PERMISSION_RATE_LIMITED')]);
  });

  it('waits for that earlier request in silence when the user gave up', async () => {
    const response = deferred<ArqosConnectResult>();
    service.connect.mockReturnValueOnce(response.promise);
    const starting = start(META);
    await flush();
    await run(callActions.cancelPlacingCall());
    response.resolve(
      permissionRequired({ requested: false, permissionError: 'permission_rate_limited' }),
    );
    await expect(starting).resolves.toBe('cancelled');
    expect(permissions()).toEqual({ '1:42': 'waiting' });
    expect(notices()).toEqual([]);
  });

  it.each([[undefined], ['permission_request_failed']])(
    'tells that the request could not be sent, and does not wait (%s)',
    async permissionError => {
      service.connect.mockResolvedValueOnce(
        permissionRequired({ requested: false, ...(permissionError ? { permissionError } : {}) }),
      );
      await expect(start(META)).resolves.toBe('failed');
      expectReleased();
      expect(permissions()).toEqual({});
      expect(notices()).toEqual([text('PERMISSION_REQUEST_FAILED')]);
      await expectRedialFree(META);
    },
  );

  it.each<[string, StartArqosCallParams, AlternateOffer]>([
    ['names the primary', META, { line: 'primary', provider: 'wzz' }],
    ['comes on a call by the secondary', { ...WZZ, line: 'secondary' }, WZZ_OFFER],
  ])('fails without an offer or a wait when the alternate %s', async (_, params, alternate) => {
    service.connect.mockResolvedValueOnce(
      permissionRequired({ line: params.line ?? 'primary', requested: false, alternate }),
    );
    await expect(start(params)).resolves.toBe('failed');
    expectReleased();
    expect(permissions()).toEqual({});
    expect(notices()).toEqual([GENERIC]);
  });

  it('is a plain failure on a ZuckZap line', async () => {
    service.connect.mockResolvedValueOnce(permissionRequired({ alternate: META_OFFER }));
    await expect(start(WZZ)).resolves.toBe('failed');
    expect(permissions()).toEqual({});
    expect(notices()).toEqual([GENERIC]);
  });
});

describe('a refused connect', () => {
  it.each<[string, StartArqosCallParams, AlternateOffer]>([
    ['line_disconnected', WZZ, META_OFFER],
    ['line_token_invalid', WZZ, META_OFFER],
    ['provider_unreachable', WZZ, META_OFFER],
    ['provider_error', META, WZZ_OFFER],
    ['provider_error', META, META_OFFER],
  ])('returns the alternate of a %s, without a notice', async (reason, params, alternate) => {
    service.connect.mockRejectedValueOnce(refusal(reason, { alternate }));
    await expect(start(params)).resolves.toEqual({
      status: 'alternate_offered',
      reason,
      alternate,
    });
    expectReleased();
    expect(notices()).toEqual([]);
    await wait(60_000);
    expect(service.callState).not.toHaveBeenCalled();
    await expectRedialFree(params);
  });

  const LINES: [string, StartArqosCallParams][] = [
    ['Meta', META],
    ['ZuckZap', WZZ],
  ];
  describe.each(LINES)('on a %s line', (_name, params) => {
    it.each([
      ['line_disconnected', refusal('line_disconnected')],
      ['line_token_invalid', refusal('line_token_invalid')],
      ['provider_unreachable', refusal('provider_unreachable')],
      ['call_in_progress', refusal('call_in_progress')],
      ['calls_disabled', refusal('calls_disabled')],
      ['provider_error', refusal('provider_error')],
      ['lines_busy', httpError(503, { error: 'x', code: 'lines_busy', dialed: false })],
      ['lines_busy', httpError(503, { code: 'lines_busy' })],
    ])('gives the notice of %s and frees the redial', async (code, error) => {
      service.connect.mockRejectedValueOnce(error);
      await expect(start(params)).resolves.toBe('failed');
      expectReleased();
      expect(notices()).toEqual([text(code.toUpperCase())]);
      await wait(60_000);
      expect(service.callState).not.toHaveBeenCalled();
      expect(service.terminate).not.toHaveBeenCalled();
      expect(loadInboxes).not.toHaveBeenCalled();
      await expectRedialFree(params);
    });

    it('starts no lookup after a gateway status that says nothing was dialed', async () => {
      service.connect.mockRejectedValueOnce(httpError(502, { code: 'new_code', dialed: false }));
      await expect(start(params)).resolves.toBe('failed');
      expect(notices()).toEqual([GENERIC]);
      expect(service.callState).not.toHaveBeenCalled();
      await expectRedialFree(params);
    });

    it('looks for the call of a dial_unconfirmed, and holds the redial meanwhile', async () => {
      const { inboxId, conversationDisplayId } = params;
      service.connect.mockRejectedValueOnce(refusal('dial_unconfirmed', { dialed: null }));
      service.callState.mockResolvedValueOnce({}).mockResolvedValueOnce({
        call_sid: SID,
        call_direction: 'outbound',
        call_status: 'ringing',
        call_agent_id: 1,
      });
      await expect(start(params)).resolves.toBe('failed');
      expect(notices()).toEqual([text('DIAL_UNCONFIRMED')]);
      await expect(start(params)).resolves.toBe('busy');
      expect(notices()).toEqual([text('DIAL_UNCONFIRMED'), text('PREVIOUS_ENDING')]);
      expect(service.connect).toHaveBeenCalledTimes(1);
      await wait(5_000);
      expect(service.callState).toHaveBeenCalledWith(conversationDisplayId, 1);
      expect(service.terminate.mock.calls).toEqual([[inboxId, SID, 1]]);
      await expectRedialFree(params);
    });

    it.each(['provider_error', 'line_disconnected'])(
      'looks for the call of a %s that the server did dial, and holds the redial meanwhile',
      async code => {
        const { inboxId } = params;
        // Whatever comes with it, another line must not ring the contact as well.
        service.connect.mockRejectedValueOnce(
          refusal(code, { dialed: true, alternate: META_OFFER }),
        );
        service.callState.mockResolvedValueOnce({}).mockResolvedValueOnce({
          call_sid: SID,
          call_direction: 'outbound',
          call_status: 'ringing',
          call_agent_id: 1,
        });
        await expect(start(params)).resolves.toBe('failed');
        expect(notices()).toEqual([text(code.toUpperCase())]);
        await expect(start(params)).resolves.toBe('busy');
        expect(service.connect).toHaveBeenCalledTimes(1);
        await wait(5_000);
        expect(service.terminate.mock.calls).toEqual([[inboxId, SID, 1]]);
        await expectRedialFree(params);
      },
    );

    it('looks for the call of a dial_unconfirmed even after the user gave up', async () => {
      const response = deferred<ArqosConnectResult>();
      service.connect.mockReturnValueOnce(response.promise);
      const starting = start(params);
      await flush();
      await run(callActions.cancelPlacingCall());
      response.reject(refusal('dial_unconfirmed', { dialed: null }));
      await expect(starting).resolves.toBe('cancelled');
      expect(service.callState).toHaveBeenCalledTimes(1);
      expect(notices()).toEqual([]);
    });

    it('tells a line_changed at once, while the inboxes load', async () => {
      const loading = deferred<{ payload: [] }>();
      loadInboxes.mockReturnValueOnce(loading.promise);
      service.connect.mockRejectedValueOnce(refusal('line_changed'));
      await expect(start(params)).resolves.toBe('failed');
      expect(loadInboxes.mock.calls).toEqual([[RELOAD]]);
      expect(notices()).toEqual([text('LINE_CHANGED')]);
      expectReleased();
      expect(service.connect).toHaveBeenCalledTimes(1);
      // Otherwise the inboxes of this user could arrive after a logout.
      let isDrained = false;
      const draining = actionDrainsSettled().then(() => (isDrained = true));
      await flush();
      expect(isDrained).toBe(false);
      loading.resolve({ payload: [] });
      await draining;
      await expectRedialFree(params);
    });

    it.each([
      [
        'the text of the server',
        { error: 'Texto do servidor.' },
        { message: 'Texto do servidor.' },
      ],
      ['the usual notice without a text', {}, GENERIC],
      ['the usual notice for a blank text', { error: '  ' }, GENERIC],
      ['the usual notice for a long text', { error: 'x'.repeat(201) }, GENERIC],
    ])('shows, for a code it does not know, %s', async (_, body, notice) => {
      service.connect.mockRejectedValueOnce(httpError(422, { code: 'toString', ...body }));
      await expect(start(params)).resolves.toBe('failed');
      expect(notices()).toEqual([notice]);
    });

    it.each([
      ['forbidden', httpError(403, { error: 'x', code: 'calls_disabled' }), 'ERRORS.NOT_ALLOWED'],
      ['failed', httpError(401, { error: 'x', code: 'calls_disabled' }), undefined],
    ])('puts a refused user before the code: %s', async (result, error, message) => {
      service.connect.mockRejectedValueOnce(error);
      await expect(start(params)).resolves.toBe(result);
      expect(notices()).toEqual(message ? [{ message }] : []);
    });
  });

  it('keeps the notice of Meta for an old server, which sends no code', async () => {
    service.connect.mockRejectedValueOnce(httpError(422, { error: 'Raw text' }));
    await expect(start(META)).resolves.toBe('failed');
    expect(notices()).toEqual([GENERIC]);
  });

  it.each([[502], [503]])(
    'looks for the call of a %d with a code but no `dialed`',
    async status => {
      service.connect.mockRejectedValueOnce(httpError(status, { error: 'x', code: 'new_code' }));
      await expect(start(WZZ)).resolves.toBe('failed');
      expect(service.callState).toHaveBeenCalledTimes(1);
    },
  );

  it('tells a line_changed once when the inboxes cannot be loaded', async () => {
    const logError = jest.spyOn(console, 'error').mockImplementation(() => {});
    loadInboxes.mockRejectedValueOnce(noResponse);
    service.connect.mockRejectedValueOnce(refusal('line_changed'));
    await expect(start(META)).resolves.toBe('failed');
    logError.mockRestore();
    expect(notices()).toEqual([text('LINE_CHANGED')]);
    await expectRedialFree(META);
  });

  it('offers nothing while the call may have been dialed', async () => {
    service.connect.mockRejectedValueOnce(
      httpError(504, { code: 'provider_unreachable', dialed: null, alternate: META_OFFER }),
    );
    await expect(start(WZZ)).resolves.toBe('failed');
    expect(service.callState).toHaveBeenCalledTimes(1);
  });

  it.each<[string, StartArqosCallParams, AlternateOffer]>([
    ['names the primary', WZZ, { line: 'primary', provider: 'meta' }],
    ['comes on a call by the secondary', { ...META, line: 'secondary' }, META_OFFER],
  ])('gives the plain notice when the alternate %s', async (_, params, alternate) => {
    service.connect.mockRejectedValueOnce(refusal('line_disconnected', { alternate }));
    await expect(start(params)).resolves.toBe('failed');
    expect(notices()).toEqual([text('LINE_DISCONNECTED')]);
    expect(service.callState).not.toHaveBeenCalled();
  });

  it('offers nothing for a reason it cannot name', async () => {
    service.connect.mockRejectedValueOnce(refusal('new_code', { alternate: META_OFFER }));
    await expect(start(WZZ)).resolves.toBe('failed');
    expect(notices()).toEqual([{ message: 'Texto do servidor.' }]);
  });
});

describe('an offer of the alternate that comes too late', () => {
  it.each<[string, () => unknown]>([
    ['the user gave up', () => run(callActions.cancelPlacingCall())],
    ['the user logged out', () => store.dispatch({ type: 'auth/logout' })],
  ])('is dropped when %s', async (_, leave) => {
    const response = deferred<ArqosConnectResult>();
    service.connect.mockReturnValueOnce(response.promise);
    const starting = start(META);
    await flush();
    await leave();
    response.resolve(permissionRequired({ requested: false, alternate: WZZ_OFFER }));
    await expect(starting).resolves.toBe('cancelled');
    expect(permissions()).toEqual({});
    expect(notices()).toEqual([]);
  });
});

describe('requestPermission', () => {
  it.each<[CallLine, object]>([
    ['primary', { '1:42': 'waiting' }],
    ['secondary', { '1:42:secondary': 'waiting' }],
  ])('asks the contact by the %s and waits', async (line, expected) => {
    service.requestPermission.mockResolvedValueOnce('requested');
    await expect(requestPermission(line)).resolves.toBe('requested');
    expect(service.requestPermission.mock.calls).toEqual([[42, line, 1]]);
    expect(permissions()).toEqual(expected);
    expect(notices()).toEqual([text('PERMISSION_REQUESTED')]);
    expect(service.connect).not.toHaveBeenCalled();
  });

  it('leaves the call to the caller when the contact had already allowed it', async () => {
    service.requestPermission.mockResolvedValueOnce('approved');
    await expect(requestPermission()).resolves.toBe('approved');
    expect(permissions()).toEqual({});
    expect(notices()).toEqual([]);
    expect(service.connect).not.toHaveBeenCalled();
  });

  it('waits when a request was already sent recently', async () => {
    service.requestPermission.mockRejectedValueOnce(refusal('permission_rate_limited'));
    await expect(requestPermission()).resolves.toBe('failed');
    expect(permissions()).toEqual({ '1:42': 'waiting' });
    expect(notices()).toEqual([text('PERMISSION_RATE_LIMITED')]);
  });

  it.each([
    ['failed', refusal('permission_request_failed'), [text('PERMISSION_REQUEST_FAILED')]],
    ['failed', refusal('new_code'), [{ message: 'Texto do servidor.' }]],
    // It may have been sent all the same.
    ['failed', noResponse, [GENERIC]],
    ['forbidden', httpError(403, { error: 'x' }), [{ message: 'ERRORS.NOT_ALLOWED' }]],
    ['failed', httpError(401, { errors: ['Sign in first'] }), []],
  ])('is %s, without waiting or asking again', async (result, error, expected) => {
    service.requestPermission.mockRejectedValueOnce(error);
    await expect(requestPermission()).resolves.toBe(result);
    await wait(60_000);
    expect(service.requestPermission).toHaveBeenCalledTimes(1);
    expect(permissions()).toEqual({});
    expect(notices()).toEqual(expected);
  });

  it('loads the inboxes after a line_changed', async () => {
    service.requestPermission.mockRejectedValueOnce(refusal('line_changed'));
    await expect(requestPermission()).resolves.toBe('failed');
    expect(loadInboxes.mock.calls).toEqual([[RELOAD]]);
    expect(notices()).toEqual([text('LINE_CHANGED')]);
  });

  it('sends one request for a double tap, and may send another later', async () => {
    const response = deferred<ArqosPermissionStatus>();
    service.requestPermission.mockReturnValueOnce(response.promise);
    const first = requestPermission();
    await expect(requestPermission()).resolves.toBe('busy');
    response.resolve('requested');
    await expect(first).resolves.toBe('requested');
    expect(service.requestPermission).toHaveBeenCalledTimes(1);
    expect(notices()).toHaveLength(1);
    service.requestPermission.mockResolvedValueOnce('approved');
    await expect(requestPermission()).resolves.toBe('approved');
  });

  it.each<[string, (response: ReturnType<typeof deferred<ArqosPermissionStatus>>) => void]>([
    ['success', response => response.resolve('requested')],
    ['approval', response => response.resolve('approved')],
    ['failure', response => response.reject(refusal('permission_rate_limited'))],
  ])('leaves nothing for the next user after a logout: %s', async (_, settle) => {
    const response = deferred<ArqosPermissionStatus>();
    service.requestPermission.mockReturnValueOnce(response.promise);
    const requesting = requestPermission();
    store.dispatch({ type: 'auth/logout' });
    settle(response);
    await expect(requesting).resolves.toBe('cancelled');
    expect(permissions()).toEqual({});
    expect(notices()).toEqual([]);
  });
});

describe('the notices by code', () => {
  const texts = (tree: typeof en) => tree.CONVERSATION.CALLS.ARQOS as Record<string, string>;

  it.each([
    [
      'LINE_DISCONNECTED',
      'A linha está desconectada do WhatsApp. Avise o administrador.',
      'The line is disconnected from WhatsApp. Tell the administrator.',
    ],
    [
      'LINE_TOKEN_INVALID',
      'A linha está com o acesso inválido. Avise o administrador.',
      "The line's access is invalid. Tell the administrator.",
    ],
    [
      'CALL_IN_PROGRESS',
      'Já há uma ligação em andamento com este lead.',
      'There is already a call in progress with this lead.',
    ],
    [
      'LINE_CHANGED',
      'A configuração de ligações desta caixa de entrada mudou. Tente ligar de novo.',
      'The calling setup of this inbox has changed. Try calling again.',
    ],
    [
      'CALLS_DISABLED',
      'As ligações estão desativadas nesta caixa de entrada.',
      'Calls are turned off in this inbox.',
    ],
    [
      'PROVIDER_UNREACHABLE',
      'O serviço de ligações não respondeu. Tente de novo em instantes.',
      'The calling service did not respond. Try again shortly.',
    ],
    [
      'DIAL_UNCONFIRMED',
      'Não foi possível confirmar a ligação. Aguarde alguns segundos antes de tentar de novo.',
      'The call could not be confirmed. Wait a few seconds before trying again.',
    ],
    [
      'LINES_BUSY',
      'Todas as linhas estão ocupadas. Tente de novo em instantes.',
      'All lines are busy. Try again shortly.',
    ],
    ['PROVIDER_ERROR', 'Não foi possível completar a ligação.', 'The call could not be completed.'],
    [
      'PERMISSION_RATE_LIMITED',
      'O pedido de autorização já foi enviado há pouco. Aguarde a resposta do lead.',
      "A permission request was sent recently. Wait for the lead's answer.",
    ],
    [
      'PERMISSION_REQUEST_FAILED',
      'Não foi possível enviar o pedido de autorização. Tente de novo.',
      'The permission request could not be sent. Try again.',
    ],
  ])('are the agreed texts: %s', (key, portuguese, english) => {
    expect(texts(ptBR as unknown as typeof en)[key]).toBe(portuguese);
    expect(texts(en)[key]).toBe(english);
  });
});
