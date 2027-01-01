import React from 'react';
import { AppState } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { configureStore, type AnyAction } from '@reduxjs/toolkit';

import { ArqosInterfaceHost } from '@/navigation/tabs/ArqosInterfaceHost';
import { ArqosInterfaceService } from '@/store/arqos-interface/arqosInterfaceService';
import arqosInterfaceReducer from '@/store/arqos-interface/arqosInterfaceSlice';

jest.mock('@/store/arqos-interface/arqosInterfaceService', () => ({
  ArqosInterfaceService: { acesso: jest.fn() },
}));

let mockStore: ReturnType<typeof setupStore>;
jest.mock('@/hooks', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useSyncExternalStore } = require('react');
  return {
    useAppDispatch: () => mockStore.dispatch,
    useAppSelector: (selector: (state: unknown) => unknown) =>
      useSyncExternalStore(mockStore.subscribe, () => selector(mockStore.getState())),
  };
});

const acesso = ArqosInterfaceService.acesso as jest.Mock;
const removeListener = jest.fn();
const SERVER = 'https://atendimento.arqos.online/';

const setupStore = () =>
  configureStore({
    reducer: {
      auth: (state = { user: { id: 7, account_id: 1 } }, action: AnyAction) =>
        action.type === 'test/switchAccount' ? { user: { id: 7, account_id: 2 } } : state,
      settings: (state = { installationUrl: SERVER }) => state,
      arqosInterface: arqosInterfaceReducer,
    },
  });

let onAppState: ((status: string) => void) | undefined;
let tree: ReactTestRenderer;

beforeEach(async () => {
  jest.clearAllMocks();
  acesso.mockResolvedValue({ pode_usar: true, supervisao: false });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    onAppState = listener as (status: string) => void;
    return { remove: removeListener } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  mockStore = setupStore();
  await act(async () => {
    tree = create(<ArqosInterfaceHost />);
  });
});

afterEach(() => {
  act(() => tree.unmount());
  jest.restoreAllMocks();
});

it('checks the access on mount and draws nothing', () => {
  expect(acesso).toHaveBeenCalledTimes(1);
  expect(mockStore.getState().arqosInterface.access).toEqual({ [`${SERVER}|7|1`]: true });
  expect(tree.toJSON()).toBeNull();
});

it('checks again when the account changes', async () => {
  await act(async () => {
    mockStore.dispatch({ type: 'test/switchAccount' });
  });
  expect(acesso).toHaveBeenCalledTimes(2);
  expect(mockStore.getState().arqosInterface.access).toHaveProperty([`${SERVER}|7|2`], true);
});

const MINUTE = 60_000;
/** Leaves and comes back, `ms` after the last time. */
const returnAfter = async (ms: number) => {
  const now = Date.now() + ms;
  jest.spyOn(Date, 'now').mockReturnValue(now);
  await act(async () => onAppState?.('background'));
  await act(async () => onAppState?.('inactive'));
  const before = acesso.mock.calls.length;
  await act(async () => onAppState?.('active'));
  return acesso.mock.calls.length - before;
};

it('checks again only when the app returns to the foreground', async () => {
  await act(async () => onAppState?.('background'));
  await act(async () => onAppState?.('inactive'));
  expect(acesso).toHaveBeenCalledTimes(1);
  expect(await returnAfter(MINUTE)).toBe(1);
});

it('at most once a minute, however often the app returns', async () => {
  expect(await returnAfter(0)).toBe(0);
  expect(await returnAfter(MINUTE / 2)).toBe(0);
  expect(await returnAfter(MINUTE / 2)).toBe(1);
  expect(await returnAfter(MINUTE - 1)).toBe(0);
  // The clock was set back: how long it was is not known.
  expect(await returnAfter(-MINUTE * 60)).toBe(1);
});

it('the minute of one account does not hold another', async () => {
  await returnAfter(MINUTE);
  await act(async () => void mockStore.dispatch({ type: 'test/switchAccount' }));
  expect(acesso).toHaveBeenCalledTimes(3);
  expect(await returnAfter(MINUTE / 2)).toBe(0);
});

it('a request that failed does not count, and a refusal does', async () => {
  acesso.mockRejectedValueOnce(new Error('Network Error'));
  expect(await returnAfter(MINUTE)).toBe(1);
  acesso.mockRejectedValueOnce(
    Object.assign(new Error('HTTP 404'), { response: { status: 404, data: {} } }),
  );
  expect(await returnAfter(1000)).toBe(1);
  expect(await returnAfter(1000)).toBe(0);
});

it('stops listening on unmount', () => {
  act(() => tree.unmount());
  expect(removeListener).toHaveBeenCalledTimes(1);
});
