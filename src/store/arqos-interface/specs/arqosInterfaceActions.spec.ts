import axios from 'axios';
import { configureStore, type AnyAction } from '@reduxjs/toolkit';

import { arqosInterfaceActions } from '../arqosInterfaceActions';
import { ArqosInterfaceService } from '../arqosInterfaceService';
import arqosInterfaceReducer, { accessDenied, setPreference } from '../arqosInterfaceSlice';

jest.mock('../arqosInterfaceService', () => ({ ArqosInterfaceService: { acesso: jest.fn() } }));

let mockEnabled = true;
jest.mock('@/constants/arqos', () => ({
  get ARQOS_LEADS_ENABLED() {
    return mockEnabled;
  },
}));

const acesso = ArqosInterfaceService.acesso as jest.Mock;

const SERVER = 'https://atendimento.arqos.online/';
const KEY = `${SERVER}|7|1`;
const OTHER_KEY = `${SERVER}|7|2`;

const httpError = (status: number, data?: unknown) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });

const answer = (pode_usar: boolean) => ({ pode_usar, supervisao: false });

type AuthState = { user: { id: number; account_id: number } | null };

const setupStore = (
  access: Record<string, boolean> = {},
  user: AuthState['user'] = { id: 7, account_id: 1 },
) =>
  configureStore({
    reducer: {
      auth: (state: AuthState = { user }, action: AnyAction) =>
        action.type === 'test/switchAccount' ? { user: { id: 7, account_id: 2 } } : state,
      settings: (state: { installationUrl: string } = { installationUrl: SERVER }) => state,
      arqosInterface: arqosInterfaceReducer,
    },
    preloadedState: { arqosInterface: { access, preference: {} } },
  });

beforeEach(() => {
  jest.resetAllMocks();
  mockEnabled = true;
});

describe('checkAccess', () => {
  it.each([true, false])('stores pode_usar = %s', async podeUsar => {
    acesso.mockResolvedValue(answer(podeUsar));
    const store = setupStore({ [KEY]: !podeUsar });

    await store.dispatch(arqosInterfaceActions.checkAccess());

    expect(store.getState().arqosInterface.access).toEqual({ [KEY]: podeUsar });
  });

  it.each([
    ['a role refusal (401)', httpError(401, { error: 'You are not authorized to do this action' })],
    ['a 403', httpError(403)],
    ['a server without the route (404)', httpError(404)],
  ])('takes the access away on %s', async (_, error) => {
    acesso.mockRejectedValue(error);
    const store = setupStore({ [KEY]: true });

    await store.dispatch(arqosInterfaceActions.checkAccess());

    expect(store.getState().arqosInterface.access).toEqual({ [KEY]: false });
  });

  it.each([
    ['a network error', new Error('Network Error')],
    ['a timeout', Object.assign(new Error('timeout'), { code: 'ECONNABORTED' })],
    ['a 500', httpError(500)],
    ['a 503', httpError(503)],
    ['an expired session', httpError(401, { errors: ['Sign in first'] })],
    ['a request canceled by an account switch', new axios.CanceledError('previous account')],
  ])('keeps the last answer on %s', async (_, error) => {
    acesso.mockRejectedValue(error);
    const allowed = setupStore({ [KEY]: true });
    const unknown = setupStore();

    await allowed.dispatch(arqosInterfaceActions.checkAccess());
    await unknown.dispatch(arqosInterfaceActions.checkAccess());

    expect(allowed.getState().arqosInterface.access).toEqual({ [KEY]: true });
    expect(unknown.getState().arqosInterface.access).toEqual({});
  });

  it.each([
    ['a page of a proxy', '<html></html>'],
    ['an empty body', null],
    ['pode_usar that is not a boolean', { pode_usar: 'false', supervisao: false }],
  ])('keeps the last answer on a 200 with %s', async (_, body) => {
    acesso.mockResolvedValue(body);
    const allowed = setupStore({ [KEY]: true });
    const unknown = setupStore();

    await allowed.dispatch(arqosInterfaceActions.checkAccess());
    await unknown.dispatch(arqosInterfaceActions.checkAccess());

    expect(allowed.getState().arqosInterface.access).toEqual({ [KEY]: true });
    expect(unknown.getState().arqosInterface.access).toEqual({});
  });

  it.each([
    ['an answer', () => Promise.resolve(answer(true)), true],
    ['a refusal', () => Promise.reject(httpError(403)), false],
  ])('stores %s under the account that asked for it', async (_, settle, expected) => {
    let release: () => void = () => undefined;
    acesso.mockReturnValue(new Promise<void>(resolve => (release = resolve)).then(settle));
    const store = setupStore({ [OTHER_KEY]: !expected });

    const request = store.dispatch(arqosInterfaceActions.checkAccess());
    store.dispatch({ type: 'test/switchAccount' });
    release();
    await request;

    expect(store.getState().arqosInterface.access).toEqual({
      [KEY]: expected,
      [OTHER_KEY]: !expected,
    });
  });

  it('asks nothing when the app turns the interface off', async () => {
    mockEnabled = false;
    await setupStore().dispatch(arqosInterfaceActions.checkAccess());
    expect(acesso).not.toHaveBeenCalled();
  });

  it('asks nothing without a user', async () => {
    await setupStore({}, null).dispatch(arqosInterfaceActions.checkAccess());
    expect(acesso).not.toHaveBeenCalled();
  });
});

describe('the other actions', () => {
  it('setPreference turns the interface on and off for one key', () => {
    const store = setupStore();
    store.dispatch(setPreference({ key: KEY, on: true }));
    store.dispatch(setPreference({ key: OTHER_KEY, on: true }));
    store.dispatch(setPreference({ key: KEY, on: false }));
    expect(store.getState().arqosInterface.preference).toEqual({ [KEY]: false, [OTHER_KEY]: true });
  });

  it('accessDenied takes the access of one key away and keeps the preference', () => {
    const store = setupStore({ [KEY]: true, [OTHER_KEY]: true });
    store.dispatch(setPreference({ key: KEY, on: true }));
    store.dispatch(accessDenied({ key: KEY }));
    expect(store.getState().arqosInterface).toEqual({
      access: { [KEY]: false, [OTHER_KEY]: true },
      preference: { [KEY]: true },
    });
  });
});
