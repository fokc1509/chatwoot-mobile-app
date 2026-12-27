import { AppState } from 'react-native';
import { combineReducers, configureStore } from '@reduxjs/toolkit';

import { arqosCallSync } from '@/store/call/arqosCallSync';
import { probeConverters } from '@/store/call/arqosConverter';
import converterReducer, { converterKnown } from '@/store/call/arqosConverterSlice';
import callReducer, { addCall, removeCall, setIsJoining } from '@/store/call/callSlice';

import { ARQOS_CALL_POLL_INTERVAL_MS, registerArqosCallSync } from '../arqosCallSync';

jest.mock('@/store/call/arqosCallSync', () => ({
  arqosCallSync: { syncPending: jest.fn(async () => {}) },
}));
jest.mock('@/store/call/arqosConverter', () => ({ probeConverters: jest.fn(async () => {}) }));

const syncPending = arqosCallSync.syncPending as jest.Mock;
const probe = probeConverters as jest.Mock;
const META_INBOX = { id: 7, callingEnabled: true, whatsappCallingConfig: { provider: 'meta' } };
const WZZ_INBOX = { id: 8, callingEnabled: true, whatsappCallingConfig: { provider: 'wzz' } };
const NEW_WZZ_INBOX = { ...WZZ_INBOX, id: 9 };
const load = (...inboxes: { id: number }[]) => ({ type: 'test/inboxes', inboxes });
const ring = (backend?: 'arqos') =>
  addCall({ callSid: 'c1', backend, provider: 'whatsapp', callDirection: 'inbound' });

const build = () =>
  configureStore({
    reducer: combineReducers({
      calls: callReducer,
      arqosConverters: converterReducer,
      auth: (state = { user: { id: 1, account_id: 1 } }, action: { type: string }) =>
        action.type === 'test/switch' ? { user: { id: 1, account_id: 2 } } : state,
      inboxes: (
        state: { ids: number[]; entities: object } = { ids: [], entities: {} },
        action: { type: string; inboxes?: { id: number }[] },
      ) => {
        if (action.type !== 'test/inboxes') return state;
        const inboxes = action.inboxes ?? [META_INBOX];
        return {
          ids: inboxes.map(({ id }) => id),
          entities: Object.fromEntries(inboxes.map(inbox => [inbox.id, inbox])),
        };
      },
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

describe('the converters of wzz inboxes', () => {
  const converter = (inboxId: number, enabled: boolean) =>
    converterKnown({ accountId: 1, inboxId, enabled });

  test('are asked about on mount when the inboxes are known', () => {
    store.dispatch(load(WZZ_INBOX));
    register();
    expect(probe.mock.calls).toEqual([[store]]);
  });

  test('are asked about once the inboxes arrive, and again when their list changes', () => {
    register();
    expect(probe).not.toHaveBeenCalled();
    store.dispatch(load(META_INBOX, WZZ_INBOX));
    store.dispatch({ type: 'test/anything' });
    expect(probe).toHaveBeenCalledTimes(1);
    store.dispatch(converter(8, true));
    store.dispatch(load(META_INBOX, WZZ_INBOX));
    expect(probe).toHaveBeenCalledTimes(1);
    store.dispatch(load(META_INBOX, WZZ_INBOX, NEW_WZZ_INBOX));
    expect(probe).toHaveBeenCalledTimes(2);
  });

  test('are asked about again with the same inboxes only if there was no answer', () => {
    store.dispatch(load(WZZ_INBOX));
    register();
    // One request at a time for each list, or a failure would repeat on every action.
    store.dispatch({ type: 'test/anything' });
    expect(probe).toHaveBeenCalledTimes(1);
    store.dispatch(load(WZZ_INBOX));
    expect(probe).toHaveBeenCalledTimes(2);
    store.dispatch(converter(8, false));
    store.dispatch(load(WZZ_INBOX));
    expect(probe).toHaveBeenCalledTimes(2);
  });

  test('are asked about in another account once its inboxes replace the old ones', () => {
    store.dispatch(load(WZZ_INBOX));
    register();
    probe.mockClear();
    store.dispatch({ type: 'test/switch' });
    changeAppState('active');
    // The server would say that the new account has no such inbox.
    expect(probe).not.toHaveBeenCalled();
    store.dispatch(load(NEW_WZZ_INBOX));
    expect(probe).toHaveBeenCalledTimes(1);
    changeAppState('active');
    expect(probe).toHaveBeenCalledTimes(2);
  });

  test.each([undefined, true, false])(
    'are asked about in the foreground, also when known as %s',
    enabled => {
      store.dispatch(load(WZZ_INBOX));
      if (enabled !== undefined) store.dispatch(converter(8, enabled));
      register();
      probe.mockClear();
      changeAppState('background');
      expect(probe).not.toHaveBeenCalled();
      changeAppState('active');
      expect(probe.mock.calls).toEqual([[store]]);
    },
  );

  describe('on a secondary line', () => {
    const secondary = { provider: 'wzz', enabled: true };
    const MIXED = { ...META_INBOX, whatsappCallingConfig: { provider: 'meta', secondary } };
    const TWO_WZZ = { ...WZZ_INBOX, whatsappCallingConfig: { provider: 'wzz', secondary } };
    const onSecondary = (inboxId: number, enabled: boolean) =>
      converterKnown({ accountId: 1, inboxId, line: 'secondary', enabled });

    test('are asked about when it is the only wzz line, and sync once on', () => {
      store.dispatch(load(MIXED));
      register();
      expect(probe).toHaveBeenCalledTimes(1);
      syncPending.mockClear();
      store.dispatch(onSecondary(7, true));
      store.dispatch({ type: 'test/anything' });
      expect(syncPending).toHaveBeenCalledTimes(1);
    });

    test('are asked about when the line appears in a known inbox', () => {
      store.dispatch(load(WZZ_INBOX));
      store.dispatch(converter(8, true));
      register();
      probe.mockClear();
      store.dispatch(load(TWO_WZZ));
      expect(probe).toHaveBeenCalledTimes(1);
    });

    test('are not taken for answered because the primary line is', () => {
      store.dispatch(load(TWO_WZZ));
      register();
      store.dispatch(converter(8, true));
      probe.mockClear();
      syncPending.mockClear();
      store.dispatch(load(TWO_WZZ));
      expect(probe).toHaveBeenCalledTimes(1);
      store.dispatch(onSecondary(8, true));
      expect(syncPending).toHaveBeenCalledTimes(1);
      store.dispatch(load(TWO_WZZ));
      expect(probe).toHaveBeenCalledTimes(1);
    });
  });

  test('are not asked about in an account that only calls through Meta', () => {
    store.dispatch(load(META_INBOX));
    register();
    changeAppState('active');
    store.dispatch({ type: 'test/switch' });
    store.dispatch(load(META_INBOX));
    expect(probe).not.toHaveBeenCalled();
  });

  test.each([
    ['alone', [WZZ_INBOX], 0],
    ['next to a Meta inbox', [META_INBOX, WZZ_INBOX], 1],
  ])('sync once they turn out to be on: %s', (_, inboxes, before) => {
    store.dispatch(load(...inboxes));
    register();
    store.dispatch(converter(8, false));
    expect(syncPending).toHaveBeenCalledTimes(before);
    store.dispatch(converter(8, true));
    store.dispatch({ type: 'test/anything' });
    expect(syncPending).toHaveBeenCalledTimes(before + 1);
    store.dispatch(converter(8, false));
    expect(syncPending).toHaveBeenCalledTimes(before + 1);
  });
});
