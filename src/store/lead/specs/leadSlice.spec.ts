import { configureStore, isAnyOf, type AnyAction } from '@reduxjs/toolkit';

import arqosInterfaceReducer from '@/store/arqos-interface/arqosInterfaceSlice';
import { authActions } from '@/store/auth/authActions';
import { setAccount } from '@/store/auth/authSlice';

import { fetchLeads } from '../leadActions';
import {
  selectLeadByDisplayId,
  selectLeadEventMatters,
  selectLeads,
  selectLeadsGeradoEm,
  selectLeadsStatus,
  selectVendidos,
} from '../leadSelectors';
import { LeadService } from '../leadService';
import leadReducer from '../leadSlice';
import type { Lead, Vendido } from '../leadTypes';

jest.mock('../leadService', () => ({ LeadService: { list: jest.fn() } }));

const list = LeadService.list as jest.Mock;

const SERVER = 'https://atendimento.arqos.online/';
const KEY = `${SERVER}|7|1`;
const GERADO_EM = '2026-12-26T12:00:00Z';

const lead = (display_id: number) => ({ display_id, coluna: 'atendimento' }) as Lead;
const vendido = { display_id: 90 } as Vendido;
const answer = (leads: Lead[], extra: object = { vendidos: [vendido] }) => ({
  leads,
  ...extra,
  meta: { total: leads.length, gerado_em: GERADO_EM },
});
const httpError = (status: number, data?: unknown) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

type AuthState = { user: { id: number; account_id: number } | null };

const signedIn = isAnyOf(
  authActions.login.fulfilled,
  authActions.verifyMfa.fulfilled,
  authActions.loginWithSso.fulfilled,
);
const signIn = (thunk: 'login' | 'verifyMfa' | 'loginWithSso', id: number) => ({
  type: authActions[thunk].fulfilled.type,
  payload: { user: { id, account_id: 1 }, headers: {} },
  meta: {},
});

const setupStore = () => {
  const types: string[] = [];
  const store = configureStore({
    reducer: {
      auth: (state: AuthState = { user: { id: 7, account_id: 1 } }, action: AnyAction) => {
        types.push(action.type);
        if (setAccount.match(action)) return { user: { id: 7, account_id: action.payload } };
        if (signedIn(action)) return { user: (action as AnyAction).payload.user };
        if (action.type === 'test/login') return { user: action.payload };
        return state;
      },
      settings: (state: { installationUrl: string } = { installationUrl: SERVER }) => state,
      arqosInterface: arqosInterfaceReducer,
      leads: leadReducer,
    },
    preloadedState: { arqosInterface: { access: { [KEY]: true }, preference: { [KEY]: true } } },
  });
  return { store, types, leads: () => store.getState().leads };
};

const EMPTY = { leads: [], vendidos: [], geradoEm: null, status: 'ocioso' };

beforeEach(() => {
  jest.resetAllMocks();
  list.mockResolvedValue(answer([lead(1), lead(2)]));
});

describe('fetchLeads', () => {
  it('starts idle and shows loading only until the first answer', async () => {
    const { store, leads } = setupStore();
    expect(leads()).toEqual({ accountId: null, ...EMPTY });

    const first = store.dispatch(fetchLeads());
    expect(leads().status).toBe('carregando');
    await first;
    expect(leads()).toEqual({
      accountId: 1,
      leads: [lead(1), lead(2)],
      vendidos: [vendido],
      geradoEm: GERADO_EM,
      status: 'pronto',
    });

    const second = store.dispatch(fetchLeads());
    expect(leads().status).toBe('pronto');
    await second;
  });

  it('replaces the whole list, and takes missing vendidos as none', async () => {
    const { store, leads } = setupStore();
    await store.dispatch(fetchLeads());
    list.mockResolvedValue(answer([lead(3)], {}));
    await store.dispatch(fetchLeads());

    expect(leads()).toMatchObject({ leads: [lead(3)], vendidos: [] });
  });

  it('on error keeps the list, says so, and is ready again when the next one works', async () => {
    const { store, leads } = setupStore();
    await store.dispatch(fetchLeads());
    list.mockRejectedValueOnce(httpError(500));
    await store.dispatch(fetchLeads());
    expect(leads()).toMatchObject({
      leads: [lead(1), lead(2)],
      vendidos: [vendido],
      geradoEm: GERADO_EM,
      status: 'erro',
    });

    const next = store.dispatch(fetchLeads());
    expect(leads().status).toBe('erro');
    await next;
    expect(leads().status).toBe('pronto');
  });

  it('shows loading again when the first one failed', async () => {
    const { store, leads } = setupStore();
    list.mockRejectedValueOnce(new Error('Network Error'));
    await store.dispatch(fetchLeads());
    expect(leads()).toEqual({ accountId: 1, ...EMPTY, status: 'erro' });

    const next = store.dispatch(fetchLeads());
    expect(leads().status).toBe('carregando');
    await next;
  });

  it.each([
    ['a page of a proxy', '<html></html>'],
    ['leads that are not a list', { leads: null, meta: { gerado_em: GERADO_EM } }],
    ['an answer without meta', { leads: [] }],
  ])('takes a 200 with %s as an error', async (_, body) => {
    const { store, leads } = setupStore();
    await store.dispatch(fetchLeads());
    list.mockResolvedValue(body);
    await store.dispatch(fetchLeads());

    expect(leads()).toMatchObject({ leads: [lead(1), lead(2)], status: 'erro' });
  });
});

describe('refusal', () => {
  it.each([
    ['403', httpError(403)],
    ['401 of the role', httpError(401, { error: 'You are not authorized to do this action' })],
  ])('%s takes the access away and does not log out', async (_, error) => {
    const { store, types } = setupStore();
    list.mockRejectedValue(error);
    await store.dispatch(fetchLeads());

    expect(store.getState().arqosInterface).toEqual({
      access: { [KEY]: false },
      preference: { [KEY]: true },
    });
    expect(types).not.toContain('auth/logout');
  });

  it('takes it from the account that asked', async () => {
    const { store } = setupStore();
    const request = deferred();
    list.mockReturnValue(request.promise);
    const fetching = store.dispatch(fetchLeads());
    store.dispatch(setAccount(2));
    request.reject(httpError(403));
    await fetching;

    expect(store.getState().arqosInterface.access).toEqual({ [KEY]: false });
  });

  it.each([
    ['a 500', httpError(500)],
    ['an expired session', httpError(401, { errors: ['Sign in first'] })],
    ['a network error', new Error('Network Error')],
  ])('%s is not one', async (_, error) => {
    const { store } = setupStore();
    list.mockRejectedValue(error);
    await store.dispatch(fetchLeads());

    expect(store.getState().arqosInterface.access).toEqual({ [KEY]: true });
  });
});

describe('another account', () => {
  it('empties the list at once', async () => {
    const { store, leads } = setupStore();
    await store.dispatch(fetchLeads());
    store.dispatch(setAccount(2));

    expect(leads()).toEqual({ accountId: 2, ...EMPTY });
  });

  it('keeps the list when the account chosen is the current one', async () => {
    const { store, leads } = setupStore();
    await store.dispatch(fetchLeads());
    store.dispatch(setAccount(1));

    expect(leads()).toMatchObject({ leads: [lead(1), lead(2)], status: 'pronto' });
  });

  it.each([
    ['answer', (request: ReturnType<typeof deferred>) => request.resolve(answer([lead(1)]))],
    ['failure', (request: ReturnType<typeof deferred>) => request.reject(httpError(500))],
  ])('drops the late %s of the previous one', async (_, settle) => {
    const { store, leads } = setupStore();
    const late = deferred();
    list.mockReturnValueOnce(late.promise);
    const fetching = store.dispatch(fetchLeads());
    store.dispatch(setAccount(2));
    settle(late);
    await fetching;
    expect(leads()).toEqual({ accountId: 2, ...EMPTY });

    list.mockResolvedValueOnce(answer([lead(3)]));
    await store.dispatch(fetchLeads());
    expect(leads()).toMatchObject({ accountId: 2, leads: [lead(3)], status: 'pronto' });
  });

  it('drops the late answer of another user of the same account', async () => {
    const { store, leads } = setupStore();
    const late = deferred();
    list.mockReturnValueOnce(late.promise);
    const fetching = store.dispatch(fetchLeads());
    store.dispatch({ type: 'test/login', payload: { id: 8, account_id: 1 } });
    late.resolve(answer([lead(1)]));
    await fetching;

    expect(leads().leads).toEqual([]);
  });

  it('empties the list when the account changed without a choice (profile refresh)', async () => {
    const { store, leads } = setupStore();
    await store.dispatch(fetchLeads());
    store.dispatch({ type: 'test/login', payload: { id: 7, account_id: 2 } });
    const fetching = store.dispatch(fetchLeads());

    expect(leads()).toEqual({ accountId: 2, ...EMPTY, status: 'carregando' });
    await fetching;
  });
});

describe('another user without a logout', () => {
  it.each(['login', 'verifyMfa', 'loginWithSso'] as const)(
    '%s empties the list, and a failure does not bring the previous one back',
    async thunk => {
      const { store, leads } = setupStore();
      await store.dispatch(fetchLeads());
      store.dispatch(signIn(thunk, 8));
      expect(leads()).toEqual({ accountId: null, ...EMPTY });

      list.mockRejectedValueOnce(httpError(500));
      await store.dispatch(fetchLeads());
      expect(leads()).toEqual({ accountId: 1, ...EMPTY, status: 'erro' });
    },
  );

  it.each([
    ['answer', (request: ReturnType<typeof deferred>) => request.resolve(answer([lead(1)]))],
    ['failure', (request: ReturnType<typeof deferred>) => request.reject(httpError(500))],
  ])('drops the late %s of the previous one', async (_, settle) => {
    const { store, leads } = setupStore();
    const late = deferred();
    list.mockReturnValueOnce(late.promise);
    const fetching = store.dispatch(fetchLeads());
    store.dispatch(signIn('loginWithSso', 8));
    settle(late);
    await fetching;

    expect(leads()).toEqual({ accountId: null, ...EMPTY });
  });
});

describe('two requests at once', () => {
  const settlements: [string, (request: ReturnType<typeof deferred>) => void][] = [
    ['answer', request => request.resolve(answer([lead(1)]))],
    ['failure', request => request.reject(httpError(500))],
    ['refusal', request => request.reject(httpError(403))],
  ];
  const twoRequests = (between: (store: ReturnType<typeof setupStore>['store']) => void) => {
    const { store, leads } = setupStore();
    const [older, newer] = [deferred(), deferred()];
    list.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const first = store.dispatch(fetchLeads());
    between(store);
    const second = store.dispatch(fetchLeads());
    return { store, leads, older, newer, first, second };
  };
  const backAndForth = (store: ReturnType<typeof setupStore>['store']) => {
    store.dispatch(setAccount(2));
    store.dispatch(setAccount(1));
  };

  describe.each([
    ['after leaving the account and returning', backAndForth],
    ['after turning the interface off and on', () => {}],
  ])('%s', (_, between) => {
    it.each(settlements)('the older %s does not replace the newer list', async (__, settle) => {
      const { store, leads, older, newer, first, second } = twoRequests(between);
      newer.resolve(answer([lead(3)]));
      await second;
      settle(older);

      expect((await first).payload).toBe('stale');
      expect(leads()).toMatchObject({ accountId: 1, leads: [lead(3)], status: 'pronto' });
      expect(store.getState().arqosInterface.access).toEqual({ [KEY]: true });
    });

    it.each(settlements)(
      'the older %s that comes first waits for the newer',
      async (__, settle) => {
        const { leads, older, newer, first, second } = twoRequests(between);
        settle(older);
        await first;
        expect(leads()).toEqual({ accountId: 1, ...EMPTY, status: 'carregando' });

        newer.resolve(answer([lead(3)]));
        await second;
        expect(leads()).toMatchObject({ leads: [lead(3)], status: 'pronto' });
      },
    );
  });

  it('the failure of the newer one counts, and the older answer does not hide it', async () => {
    const { leads, older, newer, first, second } = twoRequests(() => {});
    newer.reject(httpError(500));
    await second;
    older.resolve(answer([lead(1)]));
    await first;

    expect(leads()).toEqual({ accountId: 1, ...EMPTY, status: 'erro' });
  });
});

describe('selectors', () => {
  it('read the list and find a lead, also by the id of a link', async () => {
    const { store } = setupStore();
    await store.dispatch(fetchLeads());
    const state = store.getState();

    expect(selectLeads(state)).toEqual([lead(1), lead(2)]);
    expect(selectVendidos(state)).toEqual([vendido]);
    expect(selectLeadsGeradoEm(state)).toBe(GERADO_EM);
    expect(selectLeadsStatus(state)).toBe('pronto');
    expect(selectLeadByDisplayId(state, 2)).toEqual(lead(2));
    expect(selectLeadByDisplayId(state, '2')).toEqual(lead(2));
    expect(selectLeadByDisplayId(state, 99)).toBeUndefined();
  });

  it.each([
    ['a lead of the list with another broker', { displayId: 1, assigneeIds: [8] }, true],
    ['a conversation of the user outside the list', { displayId: 50, assigneeIds: [8, 7] }, true],
    ['a conversation of someone else', { displayId: 50, assigneeIds: [8] }, false],
    ['a conversation of nobody', { displayId: 50, assigneeIds: [] }, false],
  ])('an event of %s matters: %j → %s', async (_, event, expected) => {
    const { store } = setupStore();
    await store.dispatch(fetchLeads());

    expect(selectLeadEventMatters(store.getState(), event)).toBe(expected);
  });
});
