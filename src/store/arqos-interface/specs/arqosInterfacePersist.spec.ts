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

const KEY = 'https://atendimento.arqos.online/|7|1';
const saved = { access: { [KEY]: true }, preference: { [KEY]: true } };

const serialize = (state: Record<string, unknown>) =>
  JSON.stringify(
    Object.fromEntries(Object.entries(state).map(([key, value]) => [key, JSON.stringify(value)])),
  );

const loadStore = async () => {
  let loaded!: typeof import('@/store');
  jest.isolateModules(() => {
    loaded = jest.requireActual('@/store');
  });
  const { persistor } = loaded;
  await new Promise<void>(resolve => {
    if (persistor.getState().bootstrapped) return resolve();
    persistor.subscribe(() => persistor.getState().bootstrapped && resolve());
  });
  return loaded;
};

const turnOn = (store: Awaited<ReturnType<typeof loadStore>>['store']) => {
  store.dispatch({
    type: 'arqosInterface/checkAccess/fulfilled',
    payload: { key: KEY, podeUsar: true },
  });
  store.dispatch({ type: 'arqosInterface/setPreference', payload: { key: KEY, on: true } });
};

beforeEach(async () => {
  await AsyncStorage.clear();
});

const delayRootRead = () => {
  const getItem = AsyncStorage.getItem as jest.Mock;
  const read = getItem.getMockImplementation()!;
  getItem.mockImplementation(async (key: string) => {
    if (key === 'persist:Root') await new Promise(resolve => setTimeout(resolve, 20));
    return read(key);
  });
  return () => getItem.mockImplementation(read);
};

// The root entry does not exist yet on a fresh install, and an old one is thrown away: in both
// cases the root starts from an initial state, which must not replace this slice even when it
// arrives last.
it.each([
  ['a fresh install', null],
  ['a root entry older than version 2', { _persist: { version: 1, rehydrated: true } }],
  ['a current root entry', { _persist: { version: 2, rehydrated: true } }],
])('keeps the choice across launches, starting from %s', async (_, root) => {
  if (root) await AsyncStorage.setItem('persist:Root', serialize(root));
  const restore = delayRootRead();
  const first = await loadStore();
  turnOn(first.store);
  await first.persistor.flush();

  const second = await loadStore();
  restore();

  expect(second.store.getState().arqosInterface).toMatchObject(saved);
});

it('has its own entry, outside the root one', async () => {
  const { store, persistor } = await loadStore();
  turnOn(store);
  store.dispatch({ type: 'ligacoes/setTab', payload: 'meus_cv' });
  await persistor.flush();

  const root = JSON.parse((await AsyncStorage.getItem('persist:Root')) ?? '{}');
  expect(root).toHaveProperty('ligacoes');
  expect(root).not.toHaveProperty('arqosInterface');
  expect(await AsyncStorage.getItem('persist:arqosInterface')).not.toBeNull();
});

it('survives the logout', async () => {
  const { store, persistor } = await loadStore();
  turnOn(store);

  store.dispatch({ type: 'auth/logout' });
  await persistor.flush();

  expect(store.getState().arqosInterface).toMatchObject(saved);
  expect((await loadStore()).store.getState().arqosInterface).toMatchObject(saved);
});
