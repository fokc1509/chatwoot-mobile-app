import type { AppDispatch } from '@/store';
import { store } from '@/store';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import { resetCallDebug, setRelayForced } from '@/services/voice/callDebug';
import { callEngine } from '@/services/voice/callEngine';
import { getAppIdentity } from '@/utils/appIdentity';

import { arqosOutboundActions } from '../arqosOutboundActions';
import { answerWzzCall, type WzzJoinContext } from '../arqosWzzInbound';
import { createWzzOffer } from '../arqosWzzOutbound';
import type { LiveCall } from '../callTypes';

jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  const arqosPermissions = require('@/store/call/arqosPermissionSlice').default;
  const arqosConverters = require('@/store/call/arqosConverterSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const inbox = { id: 7, callingEnabled: true, whatsappCallingConfig: { provider: 'meta' } };
  const auth = { user: { id: 1, account_id: 1, accounts: [] } };
  return {
    store: configureStore({
      reducer: combineReducers({
        calls,
        arqosPermissions,
        arqosConverters,
        auth: (state = auth) => state,
        inboxes: (state = { ids: [7], entities: { 7: inbox } }) => state,
        conversations: (state = { ids: [42], entities: { 42: { id: 42, inboxId: 7 } } }) => state,
      }),
    }),
  };
});
jest.mock('@/utils/appIdentity', () => ({ getAppIdentity: jest.fn() }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('react-native-permissions', () => ({ openSettings: jest.fn() }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('react-native-device-info', () => ({ isEmulatorSync: () => false }));
jest.mock('@/utils/subscriptionDeviceId', () => ({
  getSubscriptionDeviceId: jest.fn(async () => 'app:this-phone'),
}));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: { connect: jest.fn(), rtcConfig: jest.fn(), callState: jest.fn() },
}));
jest.mock('@/services/voice/webrtcEngine', () => ({
  setWebrtcConnectedHandler: jest.fn(),
  setWebrtcConnectionLostHandler: jest.fn(),
  setMicrophoneGrantedHandler: jest.fn(),
  ensureMicrophonePermission: jest.fn(async () => {}),
  webrtcEngine: { hangup: jest.fn(async () => {}) },
}));
jest.mock('../../../../modules/chatwoot-calls/src/ChatwootCallsModule', () => ({
  __esModule: true,
  default: {
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    getPendingCalls: jest.fn(() => []),
    reportCallState: jest.fn(),
  },
}));

const SERVERS = [{ urls: 'turn:turn.test', username: 'u', credential: 'c' }];
const RELAY_ONLY = { requireRelay: true, iceTransportPolicy: 'relay' };

// The offer never succeeds: only what was asked for matters here.
const createOffer = jest.spyOn(callEngine.whatsapp, 'createOffer');

const answer = () => {
  const context: WzzJoinContext = {
    dispatch: store.dispatch as AppDispatch,
    getState: store.getState,
    isAbandoned: () => false,
    ownMedia: jest.fn(),
    releaseMedia: jest.fn(async () => {}),
    drop: jest.fn(async () => {}),
    request: jest.fn(async () => {}),
    startConnecting: jest.fn(),
    stopConnecting: jest.fn(),
    endCall: jest.fn(),
  };
  const call = {
    callSid: 'wzz.in',
    accountId: 1,
    inboxId: 8,
    backend: 'arqos',
    provider: 'whatsapp',
    media: 'wzz',
    ringExpiresAt: Date.now() + 30_000,
  } as unknown as LiveCall;
  return answerWzzCall(call, context);
};

beforeEach(() => {
  createOffer.mockReset().mockRejectedValue(new Error('No offer'));
  (ArqosCallService.rtcConfig as jest.Mock).mockResolvedValue({
    enabled: true,
    iceServers: SERVERS,
  });
  (getAppIdentity as jest.Mock).mockReturnValue({ isDev: true });
  resetCallDebug();
  setRelayForced(true);
});

it('forces the relay of the calls placed through ZuckZap', async () => {
  await expect(createWzzOffer(8, 1)).rejects.toThrow('No offer');
  expect(createOffer.mock.calls).toEqual([[SERVERS, RELAY_ONLY]]);
});

it('forces the relay of the ZuckZap calls answered here', async () => {
  await answer();
  expect(createOffer.mock.calls).toEqual([[SERVERS, RELAY_ONLY]]);
});

it('forces nothing in the production variant', async () => {
  (getAppIdentity as jest.Mock).mockReturnValue({ isDev: false });
  await expect(createWzzOffer(8, 1)).rejects.toThrow('No offer');
  await answer();
  expect(createOffer.mock.calls).toEqual([
    [SERVERS, { requireRelay: true }],
    [SERVERS, { requireRelay: true }],
  ]);
});

it('leaves the calls placed through Meta as they are', async () => {
  const placing = (store.dispatch as AppDispatch)(
    arqosOutboundActions.start({
      accountId: 1,
      conversationDisplayId: 42,
      inboxId: 7,
      caller: { name: 'Ana', phone: '' },
    }),
  );
  await placing;
  expect(createOffer.mock.calls).toEqual([[]]);
});
