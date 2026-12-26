import type { RootState } from '@/store';
import { store as appStore } from '@/store';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import { selectArqosCallButton } from '@/store/call/arqosCallButton';
import type { Conversation } from '@/types';
import actionCable from '@/utils/actionCable';

import { registerArqosCallSync } from '../arqosCallSync';

const mockListeners: Record<string, () => void> = {};
jest.mock('@kesha-antonov/react-native-action-cable', () => ({
  ActionCable: {
    createConsumer: () => ({ subscriptions: { create: jest.fn() }, disconnect: jest.fn() }),
  },
  Cable: class {
    setChannel() {
      return {
        on: (name: string, listener: () => void) => {
          mockListeners[name] = listener;
        },
      };
    }
  },
}));
jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  const arqosPermissions = require('@/store/call/arqosPermissionSlice').default;
  const arqosConverters = require('@/store/call/arqosConverterSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const listOf = (id: number) => ({
    ids: [id],
    entities: { [id]: { id, callingEnabled: true, whatsappCallingConfig: { provider: 'wzz' } } },
  });
  const reducer = combineReducers({
    calls,
    arqosPermissions,
    arqosConverters,
    auth: (
      state = { user: { id: 1, account_id: 1 } },
      action: { type: string; accountId?: number },
    ) =>
      action.type === 'test/account' ? { user: { id: 1, account_id: action.accountId } } : state,
    inboxes: (state = listOf(8), action: { type: string; id?: number }) =>
      action.type === 'test/inbox' ? listOf(action.id!) : state,
  });
  return {
    store: configureStore({
      reducer: (state: unknown, action: { type: string }) =>
        reducer(action.type === 'test/reset' ? undefined : state, action),
    }),
  };
});
jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: { pending: jest.fn(), rtcConfig: jest.fn() },
}));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));

const ON = { enabled: true, iceServers: [{ urls: 'turn:x' }] };
const rtcConfig = ArqosCallService.rtcConfig as jest.Mock;
const pending = ArqosCallService.pending as jest.Mock;
const store = appStore as unknown as Parameters<typeof registerArqosCallSync>[0];
const send = (action: { type: string; accountId?: number; id?: number }) =>
  store.dispatch(action as never);
const flush = () => new Promise(resolve => setImmediate(resolve));
const button = () =>
  selectArqosCallButton(
    store.getState() as RootState,
    { id: 42, inboxId: 8, meta: { sender: { phoneNumber: '+550000000000' } } } as Conversation,
  );
const sids = () => store.getState().calls.calls.map(call => call.callSid);
const ringing = {
  call_id: 'wzz.1',
  sdp: null,
  conversation_id: 42,
  inbox_id: 8,
  account_id: 1,
  provider: 'wzz',
  direction: 'inbound',
  ring_seconds: 15,
};

let unregister = () => {};
beforeEach(() => {
  jest.clearAllMocks();
  send({ type: 'test/reset' });
  rtcConfig.mockReset().mockResolvedValue(ON);
  pending.mockReset().mockResolvedValue([]);
});
afterEach(() => unregister());

test('after an offline start, the reconnection finds the converter and the ringing call', async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  rtcConfig.mockRejectedValue(new Error('Network Error'));
  unregister = registerArqosCallSync(store);
  const connection = actionCable.init({
    pubSubToken: 'token',
    webSocketUrl: 'ws://localhost',
    accountId: 1,
    userId: 1,
  });
  await flush();
  expect(button()).toBe('hidden');
  expect(pending).not.toHaveBeenCalled();

  rtcConfig.mockResolvedValue(ON);
  pending.mockResolvedValueOnce([ringing]);
  mockListeners.connected();
  await flush();
  expect(sids()).toEqual(['wzz.1']);
  // Busy with the call that rings.
  expect(button()).toBe('busy');
  store.dispatch({ type: 'test/reset' } as never);
  mockListeners.connected();
  await flush();
  expect(button()).toBe('idle');
  connection.disconnect();
});

test('a switch that remounts the tabs keeps what the first account knows', async () => {
  // The server only knows inbox 8 in account 1.
  rtcConfig.mockImplementation(async (inboxId: number, accountId: number) => {
    if (inboxId === 8 && accountId !== 1) throw { response: { status: 404 } };
    return ON;
  });
  unregister = registerArqosCallSync(store);
  await flush();
  expect(button()).toBe('idle');

  // As the settings screen does: the store still has the inboxes of account 1.
  send({ type: 'test/account', accountId: 2 });
  unregister();
  unregister = registerArqosCallSync(store);
  await flush();
  expect(rtcConfig).toHaveBeenCalledWith(8, 2);
  send({ type: 'test/inbox', id: 9 });
  await flush();

  send({ type: 'test/account', accountId: 1 });
  unregister();
  send({ type: 'test/inbox', id: 8 });
  expect(button()).toBe('idle');
});
