import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@notifee/react-native', () => ({ __esModule: true, default: {} }));
jest.mock('@sentry/react-native', () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  setUser: jest.fn(),
}));

const mockList = jest.fn();
jest.mock('@/store/lead/leadService', () => ({ LeadService: { list: () => mockList() } }));

const serialize = (state: Record<string, unknown>) =>
  JSON.stringify(
    Object.fromEntries(Object.entries(state).map(([key, value]) => [key, JSON.stringify(value)])),
  );

const user = { id: 7, name: 'Ana', account_id: 1 };
const EMPTY = { leads: [], vendidos: [], geradoEm: null, status: 'ocioso' };

const loadStore = async () => {
  let loaded!: typeof import('@/store') & typeof import('../leadActions');
  jest.isolateModules(() => {
    loaded = { ...jest.requireActual('@/store'), ...jest.requireActual('../leadActions') };
  });
  const { persistor } = loaded;
  await new Promise<void>(resolve => {
    if (persistor.getState().bootstrapped) return resolve();
    persistor.subscribe(() => persistor.getState().bootstrapped && resolve());
  });
  return loaded;
};

// An installed user: session and root entries written by the version before this slice.
beforeEach(async () => {
  await AsyncStorage.clear();
  await AsyncStorage.multiSet([
    ['persist:auth', serialize({ user, _persist: { version: -1, rehydrated: true } })],
    [
      'persist:Root',
      serialize({
        ligacoes: { tab: 'meus_cv' },
        _persist: { version: 2, rehydrated: true },
      }),
    ],
  ]);
  mockList.mockResolvedValue({
    leads: [{ display_id: 1 }],
    vendidos: [],
    meta: { total: 1, gerado_em: '2026-12-26T12:00:00Z' },
  });
});

it('keeps the installed user logged in with the saved state, and the list out of the disk', async () => {
  const { store, persistor, fetchLeads } = await loadStore();
  expect(store.getState().auth.user).toEqual(user);
  expect(store.getState().ligacoes.tab).toBe('meus_cv');
  expect(store.getState().leads).toEqual({ accountId: null, ...EMPTY });

  await store.dispatch(fetchLeads());
  store.dispatch({ type: 'ligacoes/setTab', payload: 'todos' });
  await persistor.flush();

  expect(store.getState().leads.leads).toHaveLength(1);
  const root = JSON.parse((await AsyncStorage.getItem('persist:Root')) ?? '{}');
  expect(root).toHaveProperty('ligacoes');
  expect(root).not.toHaveProperty('leads');
});

it('empties on logout, and the late answer does not bring the list back', async () => {
  const { store, fetchLeads } = await loadStore();
  await store.dispatch(fetchLeads());
  const late = store.dispatch(fetchLeads());
  store.dispatch({ type: 'auth/logout' });
  expect(store.getState().leads).toEqual({ accountId: null, ...EMPTY });

  await late;
  expect(store.getState().leads).toEqual({ accountId: null, ...EMPTY });
});
