import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Platform } from 'react-native';

import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import { store } from '@/store';
import { arqosCallHandlers } from '@/store/call/arqosCallHandlers';

import { useRingingSync } from '../useRingingSync';

let mockReceive: (message: { data: Record<string, string> }) => Promise<void>;

jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const reducer = combineReducers({
    calls,
    auth: (state = { user: { id: 1, account_id: 1, accounts: [] } }) => state,
    inboxes: (state = { ids: [], entities: {} }) => state,
  });
  return {
    store: configureStore({
      reducer: (state: unknown, action: { type: string }) =>
        reducer(action.type === 'test/reset' ? undefined : state, action),
    }),
  };
});
jest.mock('@/hooks', () => ({
  useAppDispatch: () => jest.requireMock('@/store').store.dispatch,
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector(jest.requireMock('@/store').store.getState()),
}));
jest.mock('@react-native-firebase/messaging', () => ({
  getMessaging: jest.fn(),
  onMessage: (_: unknown, listener: typeof mockReceive) => {
    mockReceive = listener;
    return () => {};
  },
}));
jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: { pending: jest.fn() },
}));
jest.mock('@/services/voice/callSessionCore', () => ({ applyPendingCallAction: async () => {} }));
jest.mock('@/services/voice/callLogger', () => ({ callLogger: { debug: jest.fn() } }));
jest.mock('@/services/voice/systemCall', () => ({
  systemCall: { endedBySid: jest.fn() },
  systemEndReason: jest.fn(),
}));
jest.mock('@/utils/actionCable', () => ({
  __esModule: true,
  default: { ensureConnected: jest.fn() },
}));

const pending = ArqosCallService.pending as jest.Mock;
const calls = () => store.getState().calls.calls;
const item = {
  call_id: 'wacid.1',
  sdp: 'v=0 offer',
  conversation_id: 42,
  inbox_id: 7,
  account_id: 1,
  provider: 'meta',
  ring_seconds: 8,
};
const push = (overrides: Record<string, string> = {}) => ({
  data: {
    type: 'voice_call.incoming',
    call_id: 'wacid.1',
    provider: 'whatsapp',
    backend: 'arqos',
    caller: '{"name":"Ana"}',
    inbox_id: '7',
    account_id: '1',
    conversation_display_id: '42',
    ring_seconds: '10',
    ...overrides,
  },
});

const Host = () => {
  useRingingSync();
  return null;
};
let host: ReactTestRenderer;
beforeEach(async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  store.dispatch({ type: 'test/reset' });
  pending.mockReset().mockResolvedValue([item]);
  await act(async () => {
    host = create(<Host />);
  });
});
afterEach(async () => {
  await act(async () => host.unmount());
  jest.restoreAllMocks();
});

test('an Arqos push gets its offer and deadline from the pending list', async () => {
  await act(() => mockReceive(push()));
  expect(calls()).toEqual([
    expect.objectContaining({
      callSid: 'wacid.1',
      backend: 'arqos',
      sdpOffer: 'v=0 offer',
      ringExpiresAt: expect.any(Number),
    }),
  ]);
  expect(calls()[0]).not.toHaveProperty('ringSeconds');
});

test('it does not reset a call that the socket had delivered', async () => {
  arqosCallHandlers.incoming(store, item);
  const before = calls();
  await act(() => mockReceive(push()));
  expect(calls()).toEqual(before);
  expect(pending).not.toHaveBeenCalled();
});

test('an upstream push of another account still rings directly', async () => {
  await act(() => mockReceive(push({ backend: '', id: '9', account_id: '2' })));
  expect(calls()).toEqual([expect.objectContaining({ callId: 9, accountId: 2 })]);
  expect(calls()[0].backend).toBeUndefined();
  expect(pending).not.toHaveBeenCalled();
});
