import AsyncStorage from '@react-native-async-storage/async-storage';

import { appReducer } from '@/store/reducers';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('@notifee/react-native', () => ({ __esModule: true, default: {} }));
jest.mock('@sentry/react-native', () => ({
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  setUser: jest.fn(),
}));

// redux-persist stores each top-level key as its own JSON string.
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

const savedRoot = async () => JSON.parse((await AsyncStorage.getItem('persist:Root')) ?? '{}');

const lead = { display_id: 42, lead: 'Maria' };

// What the Expo 52 build of the Arqos app (upstream 4.4.0) leaves on the device: one entry,
// version 2, with the session inside it and without the fields upstream added since.
const expo52Root = {
  auth: {
    user: { id: 1, name: 'Corretor', account_id: 1, accounts: [{ id: 1 }] },
    accessToken: null,
    headers: { 'access-token': 'token', uid: 'a@b.c', client: 'c' },
    uiFlags: { isLoggingIn: false, isResettingPassword: false, isVerifyingMfa: false },
    error: null,
    mfaToken: null,
  },
  settings: {
    baseUrl: 'atendimento.arqos.online',
    installationUrl: 'https://atendimento.arqos.online/',
    webSocketUrl: 'wss://atendimento.arqos.online/cable',
    localeValue: 'pt_BR',
    theme: 'system',
    uiFlags: { isSettingUrl: false, isUpdating: false, isLocaleSet: false },
  },
  conversations: {
    ids: [7],
    entities: { 7: { id: 7, messages: [], meta: {}, status: 'open' } },
    isLoadingConversations: false,
    isAllMessagesFetched: false,
  },
  sendMessage: {
    messageContent: 'rascunho',
    isPrivateMessage: false,
    attachments: [],
    quoteMessage: null,
  },
  ligacoes: {
    accountId: 1,
    leads: [lead],
    minhaReserva: null,
    janela: 60,
    janelas: [30, 60],
    tab: 'todos',
    isLoading: true,
    pendingDisplayId: 42,
    accessByAccount: { 1: true },
  },
  metaTemplates: {
    byInbox: { 5: { templates: [], access: true, isLoading: true } },
    empreendimentos: ['Alameda'],
  },
  _persist: { version: 2, rehydrated: true },
};

describe('root reducer', () => {
  it('registers the Arqos slices next to the slices upstream added', () => {
    const state = appReducer(undefined, { type: 'INIT' });
    expect(Object.keys(state)).toEqual(
      expect.arrayContaining([
        'ligacoes',
        'metaTemplates',
        'arqosPermissions',
        'copilot',
        'calls',
        'account',
      ]),
    );
    expect(state.ligacoes).toMatchObject({ leads: [], accessByAccount: {} });
    expect(state.metaTemplates).toEqual({ byInbox: {}, empreendimentos: [] });
  });
});

describe('the converters of the wzz inboxes', () => {
  it('are not saved, and are forgotten on logout', async () => {
    await AsyncStorage.clear();
    const { store, persistor } = await loadStore();
    store.dispatch({
      type: 'arqosConverters/converterKnown',
      payload: { accountId: 1, inboxId: 8, enabled: true },
    });
    expect(store.getState().arqosConverters).toEqual({ '1:8': true });
    await persistor.flush();
    expect(await savedRoot()).not.toHaveProperty('arqosConverters');
    store.dispatch({ type: 'auth/logout' });
    expect(store.getState().arqosConverters).toEqual({});
  });
});

describe('persistence of the Arqos slices', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('restores the state left by the Expo 52 build, without its in-flight flags', async () => {
    await AsyncStorage.setItem('persist:Root', serialize(expo52Root));

    const { store } = await loadStore();
    const state = store.getState();

    expect(state.auth.user?.id).toBe(1);
    expect(state.auth.headers).toEqual(expo52Root.auth.headers);
    expect(state.settings.installationUrl).toBe('https://atendimento.arqos.online/');
    expect(state.ligacoes).toEqual({
      ...expo52Root.ligacoes,
      isLoading: false,
      pendingDisplayId: null,
    });
    expect(state.metaTemplates).toEqual({
      byInbox: { 5: { templates: [], access: true, isLoading: false } },
      empreendimentos: ['Alameda'],
    });
    expect(state.conversations.ids).toEqual([7]);
    expect(state.calls.calls).toEqual([]);
  });

  it('keeps upstream actions working on the old shape of the message draft', async () => {
    await AsyncStorage.setItem('persist:Root', serialize(expo52Root));

    const { store } = await loadStore();
    store.dispatch({
      type: 'sendMessage/setMessageContent',
      payload: { conversationId: 7, content: 'oi' },
    });

    expect(store.getState().sendMessage.drafts).toEqual({ 7: 'oi' });
  });

  it('saves them in the root entry, and drops them on logout', async () => {
    await AsyncStorage.setItem('persist:Root', serialize(expo52Root));
    const { store, persistor } = await loadStore();

    store.dispatch({ type: 'ligacoes/setTab', payload: 'meus_cv' });
    await persistor.flush();
    const saved = await savedRoot();
    expect(JSON.parse(saved.ligacoes)).toMatchObject({ tab: 'meus_cv', leads: [lead] });
    expect(JSON.parse(saved.metaTemplates).empreendimentos).toEqual(['Alameda']);
    expect(saved).not.toHaveProperty('calls');
    expect(saved).not.toHaveProperty('arqosPermissions');

    store.dispatch({ type: 'auth/logout' });
    expect(store.getState().ligacoes).toMatchObject({ leads: [], accessByAccount: {} });
    expect(store.getState().metaTemplates).toEqual({ byInbox: {}, empreendimentos: [] });
  });
});

describe('the call that is reconnecting', () => {
  it('is not saved, and is forgotten on logout', async () => {
    await AsyncStorage.clear();
    const { store, persistor } = await loadStore();
    store.dispatch({ type: 'arqosReconnect/reconnectStarted', payload: 'wzz.1' });
    expect(store.getState().arqosReconnect).toEqual({ callSid: 'wzz.1' });
    await persistor.flush();
    expect(await savedRoot()).not.toHaveProperty('arqosReconnect');
    store.dispatch({ type: 'auth/logout' });
    expect(store.getState().arqosReconnect).toEqual({ callSid: null });
  });
});
