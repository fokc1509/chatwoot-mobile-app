import React from 'react';
import { AppState } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { configureStore } from '@reduxjs/toolkit';

import { ArqosInterfaceHost } from '@/navigation/tabs/ArqosInterfaceHost';
import { ArqosInterfaceService } from '@/store/arqos-interface/arqosInterfaceService';
import arqosInterfaceReducer, { setPreference } from '@/store/arqos-interface/arqosInterfaceSlice';
import callReducer from '@/store/call/callSlice';
import { authActions } from '@/store/auth/authActions';
import { setAccount } from '@/store/auth/authSlice';
import contactReducer from '@/store/contact/contactSlice';
import conversationReducer from '@/store/conversation/conversationSlice';
import { INTERVAL_MS, leadReload } from '@/store/lead/leadReload';
import { LeadService } from '@/store/lead/leadService';
import leadReducer from '@/store/lead/leadSlice';

jest.mock('@/store/arqos-interface/arqosInterfaceService', () => ({
  ArqosInterfaceService: { acesso: jest.fn() },
}));
jest.mock('@/store/lead/leadService', () => ({ LeadService: { list: jest.fn() } }));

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
const list = LeadService.list as jest.Mock;
const SERVER = 'https://atendimento.arqos.online/';
const KEY = `${SERVER}|7|1`;
const OTHER_KEY = `${SERVER}|7|2`;
const on = { [KEY]: true, [OTHER_KEY]: true };

const setupStore = (preference: Record<string, boolean>) =>
  configureStore({
    reducer: {
      auth: (
        state: { user: object; headers: object } = {
          user: { id: 7, account_id: 1 },
          headers: {},
        },
        action,
      ) => {
        if (setAccount.match(action)) {
          return { ...state, user: { id: 7, account_id: action.payload } };
        }
        if (authActions.loginWithSso.fulfilled.match(action)) return action.payload;
        return state;
      },
      settings: (state: { installationUrl: string } = { installationUrl: SERVER }) => state,
      arqosInterface: arqosInterfaceReducer,
      leads: leadReducer,
      calls: callReducer,
      conversations: conversationReducer,
      contacts: contactReducer,
    },
    preloadedState: { arqosInterface: { access: on, preference } },
  });

const answer = (displayId: number) => ({
  leads: [{ display_id: displayId }],
  vendidos: [],
  meta: { total: 1, gerado_em: '2026-12-26T12:00:00Z' },
});
const shown = () => mockStore.getState().leads.leads.map(({ display_id }) => display_id);
const advance = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

let tree: ReactTestRenderer;
const render = async (preference: Record<string, boolean>) => {
  mockStore = setupStore(preference);
  await act(async () => {
    tree = create(<ArqosInterfaceHost />);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  AppState.currentState = 'active';
  acesso.mockResolvedValue({ pode_usar: true, supervisao: false });
  list.mockReset().mockResolvedValue(answer(1));
});
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
});

it('with the new interface off, never asks for the list', async () => {
  await render({});
  leadReload.request();
  leadReload.onEvent({ displayId: 1, assigneeIds: [7] });
  await advance(INTERVAL_MS * 2);

  expect(list).not.toHaveBeenCalled();
});

it('starts when it is turned on and stops when it is turned off', async () => {
  await render({});
  await act(async () => void mockStore.dispatch(setPreference({ key: KEY, on: true })));
  expect(shown()).toEqual([1]);
  await advance(INTERVAL_MS);
  expect(list).toHaveBeenCalledTimes(2);

  await act(async () => void mockStore.dispatch(setPreference({ key: KEY, on: false })));
  await advance(INTERVAL_MS * 2);
  expect(list).toHaveBeenCalledTimes(2);
});

it('reloads for a lead of the list and for a conversation of the user, not for the others', async () => {
  await render(on);
  await advance(5000);
  list.mockClear();

  leadReload.onEvent({ displayId: 50, assigneeIds: [8] });
  await advance(5000);
  expect(list).not.toHaveBeenCalled();
  leadReload.onEvent({ displayId: 1, assigneeIds: [8] });
  await advance(5000);
  expect(list).toHaveBeenCalledTimes(1);
  leadReload.onEvent({ displayId: 50, assigneeIds: [7] });
  await advance(5000);
  expect(list).toHaveBeenCalledTimes(2);
});

it('on account change loads the new list at once, without the late one', async () => {
  let release!: (value: unknown) => void;
  list.mockReturnValueOnce(new Promise(resolve => (release = resolve)));
  await render(on);
  list.mockResolvedValueOnce(answer(2));
  await act(async () => void mockStore.dispatch(setAccount(2)));
  expect(shown()).toEqual([2]);

  await act(async () => release(answer(1)));
  expect(shown()).toEqual([2]);
});

// The sign-in empties the list, and the key of the user and account is still the same.
it('loads at once when the same user signs in again', async () => {
  await render(on);
  await act(async () => {
    mockStore.dispatch({
      type: authActions.loginWithSso.fulfilled.type,
      payload: { user: { id: 7, account_id: 1 }, headers: {} },
      meta: {},
    });
  });

  expect(list).toHaveBeenCalledTimes(2);
  expect(shown()).toEqual([1]);
});

it('turned off and on during a load, settles who waited and keeps the newer list', async () => {
  await render(on);
  let release!: (value: unknown) => void;
  list.mockReturnValueOnce(new Promise(resolve => (release = resolve)));
  const waiting = [jest.fn(), jest.fn()];
  leadReload.reloadNow().then(waiting[0]);
  leadReload.reloadUntil(() => false).then(waiting[1]);

  list.mockResolvedValueOnce(answer(2));
  await act(async () => void mockStore.dispatch(setPreference({ key: KEY, on: false })));
  await act(async () => void mockStore.dispatch(setPreference({ key: KEY, on: true })));
  expect(shown()).toEqual([2]);

  await act(async () => release(answer(1)));
  waiting.forEach(done => expect(done).toHaveBeenCalledTimes(1));
  expect(shown()).toEqual([2]);
});

it('a refusal stops the reloads', async () => {
  acesso.mockRejectedValue(new Error('Network Error'));
  list.mockRejectedValue(Object.assign(new Error('HTTP 403'), { response: { status: 403 } }));
  await render(on);
  await advance(INTERVAL_MS * 2);

  expect(list).toHaveBeenCalledTimes(1);
  expect(mockStore.getState().arqosInterface.access[KEY]).toBe(false);
});

it('stops on unmount', async () => {
  await render(on);
  act(() => tree.unmount());
  await advance(INTERVAL_MS * 2);

  expect(list).toHaveBeenCalledTimes(1);
});
