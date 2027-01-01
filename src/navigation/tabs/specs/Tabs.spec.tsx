import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { ConversationStack, InboxStack } from '@/navigation/stack';
import arqosInterfaceReducer, {
  accessDenied,
  setPreference,
} from '@/store/arqos-interface/arqosInterfaceSlice';
import { authActions } from '@/store/auth/authActions';
import conversationHeaderReducer, {
  setCurrentState,
} from '@/store/conversation/conversationHeaderSlice';
import conversationSelectedReducer, {
  toggleSelection,
} from '@/store/conversation/conversationSelectedSlice';
import * as icones from '@/svg-icons/tabs';
import type { Conversation } from '@/types';

import { Tabs } from '../Tabs';

// Real tab navigator, bar, icons and interface choice; the screens and what loads on mount are fake.
jest.mock('@/navigation/stack', () => ({
  ConversationStack: () => null,
  InboxStack: () => null,
  LeadsStack: () => null,
  LigacoesStack: () => null,
  SettingsStack: () => null,
}));
jest.mock('@/context', () => ({
  SideToolbarProvider: ({ children }: { children: React.ReactNode }) => children,
  useSideToolbarItems: () => null,
}));
jest.mock('@/utils', () => ({
  IOS_DESIGN: true,
  useHaptic: () => jest.fn(),
  useIsSplitLayout: () => false,
  useScaleAnimation: () => ({ handlers: {}, animatedStyle: {} }),
  useSideTabBarLayout: () => null,
  useTabBarHeight: () => 83,
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'Animated.View' },
  interpolate: () => 0,
  useAnimatedStyle: () => ({}),
  useDerivedValue: () => ({ value: 0 }),
  withSpring: (value: number) => value,
}));
jest.mock('@react-native-community/blur', () => ({ BlurView: 'BlurView' }));
jest.mock('expo-glass-effect', () => ({ isLiquidGlassAvailable: () => false }));
jest.mock('../CapsuleFill', () => ({ CapsuleFill: () => null }));
jest.mock('react-native-permissions', () => ({
  RESULTS: { GRANTED: 'granted' },
  checkNotifications: async () => ({ status: 'granted' }),
  requestNotifications: jest.fn(),
}));
jest.mock('@/screens/call/FullScreenCallPrompt', () => ({ FullScreenCallPrompt: () => null }));
jest.mock('@/screens/call/utils/callReadiness', () => ({ runCallReadiness: jest.fn() }));
jest.mock('@/hooks/useLigacaoAccess', () => ({ useLigacaoAccess: jest.fn() }));
jest.mock('@/hooks/arqosCallSync', () => ({ registerArqosCallSync: () => undefined }));
jest.mock('@/hooks/profileRefresh', () => ({ registerProfileRefresh: () => undefined }));
jest.mock('@/utils/actionCable', () => ({ __esModule: true, default: { init: jest.fn() } }));
jest.mock('@/utils/analyticsUtils', () => ({ __esModule: true, default: { identify: jest.fn() } }));
jest.mock('@/utils/sentryUtils', () => ({ setSentryUser: jest.fn() }));
jest.mock('@/utils/serverUtils', () => ({ checkServerSupport: jest.fn() }));
jest.mock('@/utils/pushUtils', () => ({ clearAllDeliveredNotifications: jest.fn() }));
const mockNada = () => ({ type: 'test/nada' });
jest.mock('@/store/inbox/inboxActions', () => ({
  inboxActions: { fetchInboxes: () => mockNada() },
}));
jest.mock('@/store/label/labelActions', () => ({
  labelActions: { fetchLabels: () => mockNada() },
}));
jest.mock('@/store/dashboard-app/dashboardAppActions', () => ({
  dashboardAppActions: { index: () => mockNada() },
}));
jest.mock('@/store/custom-attribute/customAttributeActions', () => ({
  customAttributeActions: { index: () => mockNada() },
}));
jest.mock('@/store/account/accountActions', () => ({ accountActions: { show: () => mockNada() } }));
jest.mock('@/store', () => ({ store: {} }));

let mockStore: ReturnType<typeof criarStore>;
jest.mock('@/hooks', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useSyncExternalStore } = require('react');
  return {
    useAppDispatch: () => mockStore.dispatch,
    useAppSelector: (selector: (state: unknown) => unknown) =>
      useSyncExternalStore(mockStore.subscribe, () => selector(mockStore.getState())),
  };
});

const SERVIDOR = 'https://atendimento.arqos.online/';
const KEY = `${SERVIDOR}|7|1`;
const USUARIO = {
  id: 7,
  account_id: 1,
  pubsub_token: 'x',
  accounts: [{ id: 1, role: 'agent', permissions: ['agent'] }],
};

const reducer = combineReducers({
  auth: (state: object = { user: USUARIO, headers: {} }) => state,
  settings: (state: object = { installationUrl: SERVIDOR, webSocketUrl: '', version: '4.0.0' }) =>
    state,
  ligacoes: (state: object = { accessByAccount: { 1: true } }) => state,
  arqosInterface: arqosInterfaceReducer,
  conversationHeader: conversationHeaderReducer,
  conversationSelected: conversationSelectedReducer,
});
const criarStore = (nova: boolean) =>
  configureStore({
    reducer,
    preloadedState: {
      arqosInterface: { access: { [KEY]: true }, preference: { [KEY]: nova } },
    } as never,
    middleware: getDefault => getDefault({ serializableCheck: false }),
  });

const navegacao = createNavigationContainerRef<Record<string, undefined>>();
let tree: ReactTestRenderer;
const montar = async (nova: boolean) => {
  mockStore = criarStore(nova);
  await act(async () => {
    tree = create(
      <NavigationContainer ref={navegacao}>
        <Tabs />
      </NavigationContainer>,
    );
  });
};
const abas = () => navegacao.getRootState().routeNames;
const atual = () => navegacao.getCurrentRoute()?.name;
const irPara = (nome: string) => act(async () => navegacao.navigate(nome));
const escolher = (on: boolean) =>
  act(async () => void mockStore.dispatch(setPreference({ key: KEY, on })));
const botoes = () =>
  tree.root
    .findAll(({ type, props }) => typeof type !== 'string' && props.accessibilityRole === 'button')
    .filter(({ props }) => props.onPress)
    .map(({ props }) => [props.accessibilityLabel, props.accessibilityState.selected ?? false]);
const desenhados = () =>
  Object.entries(icones)
    .filter(([, icone]) => tree.root.findAllByType(icone as React.ComponentType).length > 0)
    .map(([nome]) => nome)
    .sort();
const selecionarConversa = () =>
  act(async () => {
    mockStore.dispatch(setCurrentState('Select'));
    mockStore.dispatch(toggleSelection({ conversation: { id: 1 } as Conversation }));
  });
const selecao = () => {
  const { conversationHeader, conversationSelected } = mockStore.getState();
  return [
    conversationHeader.currentState,
    Object.keys(conversationSelected.selectedConversations).length,
  ];
};
const SEM_SELECAO = ['none', 0];

beforeEach(() => {
  jest.spyOn(authActions, 'getProfile').mockImplementation(mockNada as never);
});
afterEach(() => {
  act(() => tree.unmount());
  jest.restoreAllMocks();
});

describe('com a interface antiga', () => {
  it('as abas, a ordem, os ícones e a primeira tela são os de sempre', async () => {
    await montar(false);

    expect(abas()).toEqual(['Inbox', 'Conversations', 'Ligacoes', 'Settings']);
    expect(atual()).toBe('Inbox');
    expect(botoes()).toEqual([
      [undefined, true],
      [undefined, false],
      ['Ligações', false],
      [undefined, false],
    ]);
    expect(desenhados()).toEqual([
      'ConversationIconOutline',
      'InboxIconFilled',
      'QueueIconOutline',
      'SettingsIconOutline',
    ]);
    expect(tree.root.findAllByType(InboxStack)).toHaveLength(1);
  });

  it('ao montar, limpa a seleção de conversas', async () => {
    await montar(false);
    await selecionarConversa();
    act(() => tree.unmount());
    await act(async () => {
      tree = create(
        <NavigationContainer ref={navegacao}>
          <Tabs />
        </NavigationContainer>,
      );
    });

    expect(selecao()).toEqual(SEM_SELECAO);
  });
});

describe('com a nova interface', () => {
  it('Leads é a primeira aba e a tela inicial, no lugar de Conversas', async () => {
    await montar(true);

    expect(abas()).toEqual(['Leads', 'Inbox', 'Ligacoes', 'Settings']);
    expect(atual()).toBe('Leads');
    expect(botoes()).toEqual([
      ['Leads', true],
      [undefined, false],
      ['Ligações', false],
      [undefined, false],
    ]);
    expect(desenhados()).toEqual([
      'InboxIconOutline',
      'LeadsIconFilled',
      'QueueIconOutline',
      'SettingsIconOutline',
    ]);
    expect(tree.root.findAllByType(ConversationStack)).toEqual([]);

    await irPara('Settings');
    expect(desenhados()).toContain('LeadsIconOutline');
  });
});

describe('troca de interface', () => {
  it('em Ajustes, continua em Ajustes, para um lado e para o outro', async () => {
    await montar(false);
    await irPara('Settings');

    await escolher(true);
    expect(abas()).toEqual(['Leads', 'Inbox', 'Ligacoes', 'Settings']);
    expect(atual()).toBe('Settings');

    await escolher(false);
    expect(abas()).toEqual(['Inbox', 'Conversations', 'Ligacoes', 'Settings']);
    expect(atual()).toBe('Settings');
  });

  it('com Conversas aberta, vai para Leads', async () => {
    await montar(false);
    await irPara('Conversations');
    await escolher(true);

    expect(atual()).toBe('Leads');
  });

  it('quem perde o acesso com Leads aberta vai para a Caixa de entrada', async () => {
    await montar(true);
    expect(atual()).toBe('Leads');
    await act(async () => void mockStore.dispatch(accessDenied({ key: KEY })));

    expect(abas()).toEqual(['Inbox', 'Conversations', 'Ligacoes', 'Settings']);
    expect(atual()).toBe('Inbox');
  });

  it.each([true, false])('solta a seleção, que esconde a barra (para a nova: %s)', async nova => {
    await montar(!nova);
    await selecionarConversa();
    expect(selecao()).toEqual(['Select', 1]);

    await escolher(nova);
    expect(selecao()).toEqual(SEM_SELECAO);
  });
});
