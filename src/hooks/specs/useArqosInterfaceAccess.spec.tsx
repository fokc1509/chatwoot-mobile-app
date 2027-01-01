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
  acesso.mockResolvedValue({ pode_usar: true, supervisao: false, inbox_id: 5 });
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

it('checks again only when the app returns to the foreground', async () => {
  await act(async () => onAppState?.('background'));
  await act(async () => onAppState?.('inactive'));
  expect(acesso).toHaveBeenCalledTimes(1);
  await act(async () => onAppState?.('active'));
  expect(acesso).toHaveBeenCalledTimes(2);
});

it('stops listening on unmount', () => {
  act(() => tree.unmount());
  expect(removeListener).toHaveBeenCalledTimes(1);
});
