import { combineReducers, configureStore, type UnknownAction } from '@reduxjs/toolkit';
import React from 'react';
import { ActivityIndicator } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { apiService } from '@/services/APIService';
import arqosInterfaceReducer from '@/store/arqos-interface/arqosInterfaceSlice';
import { setAccount } from '@/store/auth/authSlice';
import conversationReducer, { addConversation } from '@/store/conversation/conversationSlice';
import { fetchLeads } from '@/store/lead/leadActions';
import { leadReload } from '@/store/lead/leadReload';
import leadReducer from '@/store/lead/leadSlice';
import { transformConversation } from '@/utils/camelCaseKeys';

import { ConversationRoute } from '../ConversationRoute';

jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn() } }));

// The two screens only record when they are mounted, drawn and left.
const mockLog: string[] = [];
function mockTela(nome: string) {
  return (props: { route: { params: object }; situacao?: string }) => {
    const { useEffect } = jest.requireActual<typeof React>('react');
    useEffect(() => {
      mockLog.push(`+ ${nome}`);
      return () => void mockLog.push(`- ${nome}`);
    }, []);
    mockLog.push(
      [nome, props.situacao, JSON.stringify(props.route.params)].filter(Boolean).join(' '),
    );
    return null;
  };
}
jest.mock('@/screens/chat-screen/ChatScreen', () => ({
  __esModule: true,
  default: mockTela('conversa'),
}));
jest.mock('@/screens/leads/LeadScreen', () => ({ LeadScreen: mockTela('lead') }));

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
const criarStore = (novaNaConta: Record<number, boolean>) => {
  const acesso = Object.fromEntries(
    Object.entries(novaNaConta).map(([conta, nova]) => [`${SERVIDOR}|7|${conta}`, nova]),
  );
  return configureStore({
    reducer: combineReducers({
      auth: (
        state: { user: object } = { user: { id: 7, account_id: 1 } },
        action: UnknownAction,
      ) => (setAccount.match(action) ? { user: { id: 7, account_id: action.payload } } : state),
      settings: (state = { installationUrl: SERVIDOR }) => state,
      arqosInterface: arqosInterfaceReducer,
      leads: leadReducer,
      conversations: conversationReducer,
    }),
    preloadedState: { arqosInterface: { access: acesso, preference: acesso } } as never,
  });
};
const chegar = (accountId: number, ...ids: number[]) => {
  mockStore.dispatch({ type: fetchLeads.pending.type, meta: { accountId } });
  mockStore.dispatch({
    type: fetchLeads.fulfilled.type,
    payload: { leads: ids.map(display_id => ({ display_id })), vendidos: [], geradoEm: 'agora' },
  });
};

const conversa = (extra: object = {}) => ({
  id: 20,
  inbox_id: 5,
  status: 'open',
  meta: { assignee: { id: 7 } },
  messages: [],
  ...extra,
});
const guardarCopia = () =>
  mockStore.dispatch(addConversation(transformConversation(conversa() as never)));
const naLoja = () => mockStore.getState().conversations.entities[20];
const pedidos = () => (apiService.get as jest.Mock).mock.calls;

let tree: ReactTestRenderer;
let reloadNow: jest.SpyInstance;
const rota = (params: object) => {
  const props = { route: { params }, navigation: {} } as unknown;
  return <ConversationRoute {...(props as React.ComponentProps<typeof ConversationRoute>)} />;
};
const abrir = (params: object) => act(async () => void (tree = create(rota(params))));
const reabrir = (params: object) => act(async () => tree.update(rota(params)));
const fazer = (acao: () => void) => act(async () => acao());
const aconteceu = () => mockLog.splice(0);
const esperando = () => tree.root.findAllByType(ActivityIndicator).length > 0;

beforeEach(() => {
  jest.useFakeTimers();
  aconteceu();
  const nova = conversa({ status: 'resolved', meta: { assignee: { id: 8 } } });
  (apiService.get as jest.Mock).mockReset().mockResolvedValue({ data: nova });
  reloadNow = jest.spyOn(leadReload, 'reloadNow').mockResolvedValue();
});
afterEach(() => {
  act(() => tree.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('interface antiga', () => {
  it('é a tela da conversa com os mesmos parâmetros, sem espera e sem pedido', async () => {
    mockStore = criarStore({});
    guardarCopia();
    await abrir({ conversationId: 20, primaryActorId: 900, messageId: 5 });
    expect(aconteceu()).toEqual([
      'conversa {"conversationId":20,"primaryActorId":900,"messageId":5}',
      '+ conversa',
    ]);

    // A push reuses the screen, as it does today: nothing is mounted again.
    await reabrir({ conversationId: 21 });
    await fazer(() => void mockStore.dispatch(setAccount(2)));
    expect(aconteceu().filter(linha => /^[+-]/.test(linha))).toEqual([]);
    expect(reloadNow).not.toHaveBeenCalled();
    expect(pedidos()).toEqual([]);
  });
});

describe('interface nova', () => {
  it('abre a tela do lead e avisa quando ele sai', async () => {
    mockStore = criarStore({ 1: true });
    chegar(1, 20);
    await abrir({ conversationId: 20 });
    expect(aconteceu()).toEqual(['lead lead {"conversationId":20}', '+ lead']);

    await fazer(() => chegar(1));
    expect(aconteceu()).toEqual(['lead saiu {"conversationId":20}']);
  });

  it('o que não é lead abre na conversa, depois de conferir', async () => {
    mockStore = criarStore({ 1: true });
    await abrir({ conversationId: 20 });
    expect(esperando()).toBe(true);
    expect(aconteceu()).toEqual([]);

    await fazer(() => chegar(1, 19));
    expect(esperando()).toBe(false);
    expect(aconteceu()).toEqual(['conversa {"conversationId":20}', '+ conversa']);
  });

  it('com outro lead na mesma tela, nada do anterior fica', async () => {
    mockStore = criarStore({ 1: true });
    chegar(1, 20, 21);
    await abrir({ conversationId: 20 });
    aconteceu();
    await reabrir({ conversationId: 21 });
    expect(aconteceu()).toEqual(['lead lead {"conversationId":21}', '- lead', '+ lead']);
  });

  it('a push de outra conta nunca mostra o lead de mesmo número da anterior', async () => {
    mockStore = criarStore({ 1: true, 2: true });
    chegar(1, 20);
    await abrir({ conversationId: 20 });
    aconteceu();
    await fazer(() => void mockStore.dispatch(setAccount(2)));
    expect(aconteceu()).toEqual(['- lead']);
    expect(esperando()).toBe(true);

    await fazer(() => chegar(2, 20));
    expect(aconteceu()).toEqual(['lead lead {"conversationId":20}', '+ lead']);
  });

  it('para uma conta que usa a interface antiga, abre a conversa na hora', async () => {
    mockStore = criarStore({ 1: true, 2: false });
    chegar(1, 20);
    await abrir({ conversationId: 20 });
    aconteceu();
    await fazer(() => void mockStore.dispatch(setAccount(2)));
    expect(aconteceu()).toEqual(['conversa {"conversationId":20}', '- lead', '+ conversa']);
  });
});

describe('cópia da conversa na memória, na interface nova', () => {
  const PEDIDO = ['conversations/20', { skipGlobalErrorHandler: true }];

  it('a que não é lead é pedida de novo uma vez, só depois de conferir', async () => {
    mockStore = criarStore({ 1: true });
    guardarCopia();
    await abrir({ conversationId: 20 });
    expect(pedidos()).toEqual([]);

    await fazer(() => chegar(1, 19));
    expect(pedidos()).toEqual([PEDIDO]);
    expect(naLoja()).toMatchObject({ status: 'resolved', meta: { assignee: { id: 8 } } });

    await fazer(() => chegar(1, 18));
    expect(pedidos()).toHaveLength(1);
  });

  it('sem cópia, quem pede é a tela da conversa', async () => {
    mockStore = criarStore({ 1: true });
    await abrir({ conversationId: 20 });
    await fazer(() => chegar(1, 19));
    expect(aconteceu()).toContain('+ conversa');
    expect(pedidos()).toEqual([]);
  });

  it('a do lead é da tela do lead', async () => {
    mockStore = criarStore({ 1: true });
    guardarCopia();
    chegar(1, 20);
    await abrir({ conversationId: 20 });
    expect(pedidos()).toEqual([]);
  });
});
