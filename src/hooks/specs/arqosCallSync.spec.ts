import { AppState } from 'react-native';
import { combineReducers, configureStore } from '@reduxjs/toolkit';

import { arqosCallSync } from '@/store/call/arqosCallSync';
import callReducer, { addCall, removeCall, setIsJoining } from '@/store/call/callSlice';

import { ARQOS_CALL_POLL_INTERVAL_MS, registerArqosCallSync } from '../arqosCallSync';

jest.mock('@/store/call/arqosCallSync', () => ({
  arqosCallSync: { syncPending: jest.fn(async () => {}) },
}));

const syncPending = arqosCallSync.syncPending as jest.Mock;
const META_INBOX = { id: 7, callingEnabled: true, whatsappCallingConfig: { provider: 'meta' } };
const ring = (backend?: 'arqos') =>
  addCall({ callSid: 'c1', backend, provider: 'whatsapp', callDirection: 'inbound' });

const build = () =>
  configureStore({
    reducer: combineReducers({
      calls: callReducer,
      auth: (state = { user: { id: 1, account_id: 1 } }, action: { type: string }) =>
        action.type === 'test/switch' ? { user: { id: 1, account_id: 2 } } : state,
      inboxes: (
        state: { ids: number[]; entities: object } = { ids: [], entities: {} },
        action: { type: string },
      ) => (action.type === 'test/inboxes' ? { ids: [7], entities: { 7: META_INBOX } } : state),
    }),
  });

let store: ReturnType<typeof build>;
let unregister: () => void;
let changeAppState: (status: string) => void;
const remove = jest.fn();

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _: string,
    listener: typeof changeAppState,
  ) => {
    changeAppState = listener;
    return { remove };
  }) as never);
  store = build();
});
afterEach(() => {
  unregister();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const register = () => {
  unregister = registerArqosCallSync(
    store as unknown as Parameters<typeof registerArqosCallSync>[0],
  );
};

test('syncs on mount when the inboxes are known', () => {
  store.dispatch({ type: 'test/inboxes' });
  register();
  expect(syncPending).toHaveBeenCalledTimes(1);
});

test('syncs once the inboxes arrive and again for another account', () => {
  register();
  expect(syncPending).not.toHaveBeenCalled();
  store.dispatch({ type: 'test/inboxes' });
  store.dispatch({ type: 'test/anything' });
  expect(syncPending).toHaveBeenCalledTimes(1);
  store.dispatch({ type: 'test/switch' });
  expect(syncPending).toHaveBeenCalledTimes(2);
});

test('syncs when the app comes to the foreground', () => {
  register();
  changeAppState('background');
  expect(syncPending).not.toHaveBeenCalled();
  changeAppState('active');
  expect(syncPending.mock.calls).toEqual([[store]]);
});

test('polls every 3 seconds only while an Arqos call rings', () => {
  register();
  expect(ARQOS_CALL_POLL_INTERVAL_MS).toBe(3_000);
  expect(jest.getTimerCount()).toBe(0);
  store.dispatch(ring('arqos'));
  store.dispatch({ type: 'test/anything' });
  expect(jest.getTimerCount()).toBe(1);
  jest.advanceTimersByTime(6_000);
  expect(syncPending.mock.calls).toEqual([
    [store, { isPoll: true }],
    [store, { isPoll: true }],
  ]);
  store.dispatch(setIsJoining('c1'));
  expect(jest.getTimerCount()).toBe(0);
  store.dispatch(setIsJoining(false));
  expect(jest.getTimerCount()).toBe(1);
  store.dispatch(removeCall('c1'));
  expect(jest.getTimerCount()).toBe(0);
});

test('does not poll for a call of upstream', () => {
  register();
  store.dispatch(ring());
  expect(jest.getTimerCount()).toBe(0);
});

test('the cleanup stops everything', () => {
  register();
  store.dispatch(ring('arqos'));
  unregister();
  expect(jest.getTimerCount()).toBe(0);
  expect(remove).toHaveBeenCalledTimes(1);
  store.dispatch({ type: 'test/inboxes' });
  expect(syncPending).not.toHaveBeenCalled();
});
