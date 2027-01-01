import { combineReducers, configureStore } from '@reduxjs/toolkit';
import {
  createNavigationContainerRef,
  NavigationContainer,
  StackActions,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';
import {
  ActivityIndicator,
  AppState,
  StyleSheet,
  Text,
  View,
  type AppStateStatus,
} from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { RefsProvider } from '@/context';
import { ConversationRoute } from '@/navigation/ConversationRoute';
import { apiService } from '@/services/APIService';
import arqosInterfaceReducer from '@/store/arqos-interface/arqosInterfaceSlice';
import assignableAgentReducer from '@/store/assignable-agent/assignableAgentSlice';
import authReducer from '@/store/auth/authSlice';
import conversationReducer, {
  addConversation,
  updateConversation,
} from '@/store/conversation/conversationSlice';
import sendMessageReducer, { togglePrivateMessage } from '@/store/conversation/sendMessageSlice';
import inboxReducer from '@/store/inbox/inboxSlice';
import { inboxActions } from '@/store/inbox/inboxActions';
import { fetchLeads } from '@/store/lead/leadActions';
import { leadReload } from '@/store/lead/leadReload';
import leadReducer from '@/store/lead/leadSlice';
import type { Lead } from '@/store/lead/leadTypes';
import macroReducer from '@/store/macro/macroSlice';
import { metaTemplateActions } from '@/store/meta-template/metaTemplateActions';
import metaTemplateReducer from '@/store/meta-template/metaTemplateSlice';
import notificationReducer from '@/store/notification/notificationSlice';
import { transformConversation, transformInbox } from '@/utils/camelCaseKeys';
import { showToast } from '@/utils/toastUtils';

import { EtapaFaixa } from '../components/EtapaFaixa';
import { LeadHeader } from '../components/LeadHeader';
import { LeadScreen } from '../LeadScreen';
import { useSairDoLead } from '../useSairDoLead';

// Real store, services, navigation and route: what is checked is what the broker sees, where the
// screen goes and what reaches the server. The chat has its own specs: here it is a stand-in.
jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('react-native-reanimated', () => {
  const { Text: T, View: V } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { Text: T, View: V, createAnimatedComponent: (componente: unknown) => componente },
    useSharedValue: (value: unknown) => ({ value }),
  };
});
jest.mock('@/utils', () => ({ useSideTabBarLayout: () => null }));
jest.mock('@/screens/chat-screen/ChatScreen', () => {
  const { Text: T } = jest.requireActual('react-native');
  const ChatScreen = () => <T>tela da conversa</T>;
  return { __esModule: true, default: ChatScreen };
});

const mockFoco = jest.fn();
const mockMontagens: string[] = [];
jest.mock('@/screens/chat-screen/ChatWindow', () => {
  const { Text: T } = jest.requireActual('react-native');
  const { useEffect } = jest.requireActual<typeof React>('react');
  const { useChatWindowContext, useRefsContext } = jest.requireActual('@/context');
  const ChatWindow = ({ conversationId }: { conversationId: number }) => {
    const { textInputRef } = useChatWindowContext();
    useRefsContext();
    useEffect(() => {
      textInputRef.current = { focus: mockFoco };
      mockMontagens.push(`chat ${conversationId}`);
      return () => void mockMontagens.push('fim do chat');
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return <T>mensagens</T>;
  };
  return { ChatWindow };
});
jest.mock('@/screens/chat-screen/components/attendance/ApprovalBanner', () => {
  const { Text: T } = jest.requireActual('react-native');
  return { ApprovalBanner: () => <T>pedido de aprovação</T> };
});
const mockAbrirFluxo = jest.fn();
jest.mock('@/screens/chat-screen/components/attendance/AttendanceFlowHost', () => ({
  useAttendanceFlow: () => ({ open: mockAbrirFluxo }),
}));
let mockBotao = { isVisible: true, isBusy: false, isApproved: false };
const mockLigar = jest.fn();
jest.mock('@/screens/call/hooks/useArqosCallButton', () => ({
  useArqosCallButton: (id?: number) => ({
    ...mockBotao,
    isVisible: id !== undefined && mockBotao.isVisible,
    call: () => mockLigar(id),
  }),
}));

let mockTecladoAberto = false;
const mockOuvintes = new Set<() => void>();
jest.mock('react-native-keyboard-controller', () => ({
  useKeyboardState: (ler: (estado: object) => unknown) => {
    const { useSyncExternalStore } = jest.requireActual<typeof React>('react');
    return ler({
      isVisible: useSyncExternalStore(
        ouvir => {
          mockOuvintes.add(ouvir);
          return () => mockOuvintes.delete(ouvir);
        },
        () => mockTecladoAberto,
      ),
    });
  },
}));
const teclado = (aberto: boolean) =>
  act(async () => {
    mockTecladoAberto = aberto;
    mockOuvintes.forEach(avisar => avisar());
  });

const SERVIDOR = 'https://atendimento.arqos.online/';
const reducer = combineReducers({
  auth: authReducer,
  settings: (state = { installationUrl: SERVIDOR }) => state,
  arqosInterface: arqosInterfaceReducer,
  leads: leadReducer,
  conversations: conversationReducer,
  sendMessage: sendMessageReducer,
  inboxes: inboxReducer,
  assignableAgents: assignableAgentReducer,
  macros: macroReducer,
  notifications: notificationReducer,
  metaTemplates: metaTemplateReducer,
});
const criarStore = () => {
  const inicial = reducer(undefined, { type: 'init' });
  const acesso = { [`${SERVIDOR}|7|1`]: true };
  return configureStore({
    reducer,
    preloadedState: {
      ...inicial,
      auth: { ...inicial.auth, user: { id: 7, account_id: 1 } },
      arqosInterface: { access: acesso, preference: acesso },
    } as unknown as ReturnType<typeof reducer>,
  });
};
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

// Terça, 29/12/2026, 10h em São Paulo.
const AGORA = Date.parse('2026-12-29T13:00:00Z');
const HORA = 3600_000;
const daqui = (horas: number) => new Date(AGORA + horas * HORA).toISOString();
const segundos = (horas: number) => (AGORA + horas * HORA) / 1000;

const lead = (extra: Partial<Lead> = {}) =>
  ({
    id: 20,
    display_id: 20,
    coluna: 'precisam',
    motivo: 'retomar_contato',
    etapa: 'atendimento',
    negociacao: null,
    nome: 'Marina Duarte',
    empreendimento: 'Jardim Aurora',
    visita: null,
    retomar: { desde: daqui(-21), devolve_em: daqui(3), destino: 'ia' },
    ultima_fala: { texto: 'Para morar. Queria com vaga coberta', de: 'lead', em: daqui(-22) },
    pode_abrir: true,
    em_corrida: false,
    ...extra,
  }) as Lead;
const COM_IA = lead({
  coluna: 'com_ia',
  motivo: null,
  retomar: null,
  com_ia_desde: daqui(-48),
  pode_abrir: false,
});

const conversa = (extra: object = {}) => ({
  id: 20,
  inbox_id: 5,
  status: 'open',
  can_reply: true,
  meta: { sender: { id: 1, name: 'Marina' }, assignee: { id: 7 }, assignee_type: 'User' },
  messages: [{ id: 1, message_type: 0, created_at: segundos(-22) }],
  last_activity_at: segundos(-22),
  ...extra,
});
const de = (id: number | null, tipo: string | null = 'User') => ({
  meta: { sender: { id: 1 }, assignee: id ? { id } : null, assignee_type: tipo },
});
const WHATSAPP = { id: 5, channel_type: 'Channel::Whatsapp' };
const COMERCIAL = {
  ...WHATSAPP,
  automacoes_comerciais: { enabled: true, botoes: { enabled: true } },
};
const COM_TEMPLATES = { ...WHATSAPP, meta_inbox_config: { enabled: true } };

const chegarLeads = (...leads: Lead[]) =>
  mockStore.dispatch({
    type: fetchLeads.fulfilled.type,
    payload: { leads, vendidos: [], geradoEm: '2026-12-29T13:00:00Z' },
  });
const fazer = (acao: () => unknown) => act(async () => void (await acao()));
const lista = (...leads: Lead[]) => fazer(() => void chegarLeads(...leads));
const mudar = (extra: object) =>
  fazer(() => void mockStore.dispatch(updateConversation(transformConversation(conversa(extra)))));

/** What the server answers, by address; without an answer the request fails. */
let respostas: Record<string, unknown>;
/** The server has the conversation as it is in memory. */
const A_DA_LOJA = 'a da loja';
let pedidos: string[];
const buscas = () => pedidos.filter(url => url === 'conversations/20').length;

let tree: ReactTestRenderer;
let reloadNow: jest.SpyInstance;
type Telas = {
  Tab: undefined;
  ChatScreen: { conversationId: number; primaryActorId?: number; primaryActorType?: string };
  ContactDetails: undefined;
  MetaTemplatePicker: object;
  MetaTemplateFill: undefined;
};
const navegacao = createNavigationContainerRef<Telas>();
const Raiz = createNativeStackNavigator<Telas>();
const Inicio = () => null;
const Outra = () => <Text>{`outra ${JSON.stringify(useRoute().params ?? null)}`}</Text>;
/** The screen that sends a template: while it sends, it cannot be left. */
let segura = false;
const Envio = () => {
  const navigation = useNavigation();
  React.useEffect(
    () =>
      navigation.addListener('beforeRemove', evento => {
        if (segura) evento.preventDefault();
      }),
    [navigation],
  );
  return null;
};
const rotas = () => navegacao.getRootState().routes.map(({ name }) => name);

const abrir = async (
  oLead: Lead,
  {
    naLoja = conversa() as object | null,
    inbox = WHATSAPP as object,
    pelaPush = false,
    embaixo = (pelaPush ? [] : ['Tab']) as (keyof Telas)[],
    tela = ConversationRoute as React.ComponentType<object>,
  } = {},
) => {
  if (respostas['conversations/20'] === A_DA_LOJA) {
    respostas['conversations/20'] = naLoja ?? conversa();
  }
  mockStore = criarStore();
  mockStore.dispatch({ type: fetchLeads.pending.type, meta: { accountId: 1 } });
  chegarLeads(oLead);
  if (naLoja) mockStore.dispatch(addConversation(transformConversation(naLoja)));
  const payload = [transformInbox(inbox)];
  mockStore.dispatch(inboxActions.fetchInboxes.fulfilled({ payload }, ''));
  const params = {
    conversationId: 20,
    ...(pelaPush && { primaryActorId: 900, primaryActorType: 'Conversation' }),
  };
  const aberta = { name: 'ChatScreen' as const, params };
  await act(async () => {
    tree = create(
      <RefsProvider>
        <NavigationContainer
          ref={navegacao}
          initialState={{ routes: [...embaixo.map(name => ({ name })), aberta] }}>
          <Raiz.Navigator screenOptions={{ headerShown: false }}>
            <Raiz.Screen name="Tab" component={Inicio} />
            <Raiz.Screen name="ChatScreen" component={tela as never} />
            <Raiz.Screen name="ContactDetails" component={Outra} />
            <Raiz.Screen name="MetaTemplatePicker" component={Outra} />
            <Raiz.Screen name="MetaTemplateFill" component={Envio} />
          </Raiz.Navigator>
        </NavigationContainer>
      </RefsProvider>,
    );
  });
  await act(async () => void (await jest.advanceTimersByTimeAsync(50)));
};

const escondido = (no: ReactTestInstance | null): boolean =>
  !!no &&
  (StyleSheet.flatten(typeof no.props.style === 'function' ? undefined : no.props.style)
    ?.display === 'none' ||
    escondido(no.parent));
const textos = (raiz: ReactTestInstance = tree.root) =>
  raiz
    .findAllByType(Text)
    .filter(no => !escondido(no))
    .map(({ props }) => [props.children].flat(Infinity))
    .filter(filhos => filhos.every(filho => typeof filho !== 'object'))
    .map(filhos => filhos.join(''));
const tocaveis = () =>
  tree.root.findAll(
    ({ type, props }) =>
      typeof type !== 'string' && !!props.onPress && /^(button|tab)$/.test(props.accessibilityRole),
  );
const rotuloDe = (no: ReactTestInstance) => no.props.accessibilityLabel ?? textos(no).join(' ');
const rotulos = () =>
  tocaveis()
    .filter(no => !escondido(no))
    .map(rotuloDe);
const tocar = async (rotulo: string) => {
  const no = tocaveis().find(candidato => rotuloDe(candidato) === rotulo);
  if (!no) throw new Error(`sem "${rotulo}" em ${rotulos().join(', ')}`);
  await act(async () => void no.props.onPress({ nativeEvent: {} }));
  await act(async () => void (await jest.advanceTimersByTimeAsync(50)));
};
const faixa = () =>
  tree.root.findAll(
    ({ type, props }) =>
      type === View && props.accessible && /^Etapa do lead/.test(props.accessibilityLabel),
  );
const carregando = () => tree.root.findAllByType(ActivityIndicator).length > 0;

const SAIU = 'Este lead não está mais com você';
const NAO_ABRIU = 'Não foi possível abrir';
const avisos = () => (showToast as jest.Mock).mock.calls.map(([{ message }]) => message);

beforeEach(() => {
  jest.useFakeTimers({ now: AGORA });
  jest.clearAllMocks();
  AppState.currentState = 'active';
  mockBotao = { isVisible: true, isBusy: false, isApproved: false };
  mockTecladoAberto = false;
  mockMontagens.splice(0);
  pedidos = [];
  respostas = {
    assignable_agents: { payload: [] },
    macros: { payload: [] },
    'conversations/20': A_DA_LOJA,
    'inboxes/5/meta_templates': [],
  };
  (apiService.get as jest.Mock).mockImplementation(async (url: string) => {
    pedidos.push(url);
    if (!(url in respostas)) throw new Error('offline');
    return { data: await respostas[url] };
  });
  (apiService.post as jest.Mock).mockImplementation(async (url: string, corpo: object) => {
    pedidos.push(`POST ${url} ${JSON.stringify(corpo)}`);
    return { data: {} };
  });
  reloadNow = jest.spyOn(leadReload, 'reloadNow').mockResolvedValue();
});
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
});

describe('topo', () => {
  it('mostra nome, empreendimento, prazo e janela', async () => {
    await abrir(lead());

    expect(textos()).toEqual(
      expect.arrayContaining([
        'Marina Duarte',
        'Jardim Aurora',
        'Volta para a IA em 3 h',
        'Janela aberta · fecha em 2 h',
      ]),
    );
  });

  it('a janela fechada diz que só cabe template', async () => {
    await abrir(lead(), { naLoja: conversa({ can_reply: false }) });
    expect(textos()).toContain('Janela fechada · só template');
  });

  it('sem nome usa o título do painel', async () => {
    await abrir(lead({ nome: null }));
    expect(textos()).toContain('Painel do lead');
  });

  it('liga para o lead da conversa', async () => {
    await abrir(lead());
    await tocar('Ligar');
    expect(mockLigar).toHaveBeenCalledWith(20);
  });

  it('sem ligação na caixa não há botão, e durante outra ele fica desligado', async () => {
    mockBotao.isVisible = false;
    await abrir(lead());
    expect(rotulos()).not.toContain('Ligar');
    act(() => tree.unmount());

    mockBotao = { isVisible: true, isBusy: true, isApproved: false };
    await abrir(lead());
    const ligar = tocaveis().find(no => rotuloDe(no) === 'Ligar')!;
    expect(ligar.props.disabled).toBe(true);
  });

  it('diz quando o lead autorizou a ligação', async () => {
    mockBotao.isApproved = true;
    await abrir(lead());
    expect(rotulos()).toContain('Ligar (autorizado)');
  });

  it('"Mais ações" só existe quando há o que abrir', async () => {
    await abrir(lead());
    expect(rotulos()).not.toContain('Mais ações');
    act(() => tree.unmount());

    const onMaisAcoes = jest.fn();
    const Tela = (props: object) => (
      <LeadScreen
        {...(props as React.ComponentProps<typeof LeadScreen>)}
        situacao="lead"
        onMaisAcoes={onMaisAcoes}
      />
    );
    await abrir(lead(), { tela: Tela });
    await tocar('Mais ações');
    expect(onMaisAcoes).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());

    // The actions are on the conversation: before it arrives there is none to take.
    respostas['conversations/20'] = new Promise(() => {});
    await abrir(lead(), { tela: Tela, naLoja: null });
    expect(rotulos()).toEqual(['Voltar']);
  });

  it('cada botão do topo tem 44 por 44', async () => {
    await abrir(lead());
    const botoes = tree.root.findByType(LeadHeader).findAll(({ props }) => !!props.onPress);
    const medidas = botoes
      .filter(({ type }) => typeof type !== 'string')
      .map(({ props }) => StyleSheet.flatten(props.style))
      .filter(Boolean);
    expect(medidas.length).toBeGreaterThan(0);
    medidas.forEach(medida => expect(medida).toMatchObject({ width: 44, height: 44 }));
  });
});

describe('etapa', () => {
  const marcas = () =>
    faixa()[0]
      .findAllByType(View)
      .map(({ props }) => StyleSheet.flatten(props.style))
      .filter(estilo => estilo?.height === 4)
      .map(({ backgroundColor }) => backgroundColor);

  it('tem cinco marcas, com as vividas pintadas, e só a atual por extenso', async () => {
    await abrir(lead({ etapa: 'visitou' }));

    const cores = marcas();
    expect(cores).toHaveLength(5);
    expect(new Set(cores.slice(0, 3)).size).toBe(1);
    expect(new Set(cores.slice(3)).size).toBe(1);
    expect(cores[0]).not.toBe(cores[4]);
    expect(textos(faixa()[0]).join('')).toContain('Visitou');
    expect(textos(faixa()[0]).join('')).not.toContain('Visita marcada');
  });

  it('é lida como um rótulo só', async () => {
    await abrir(lead());
    expect(faixa().map(({ props }) => props.accessibilityLabel)).toEqual([
      'Etapa do lead: Em atendimento, depois, Visita marcada',
    ]);
  });

  it('em negociação diz a situação no CV', async () => {
    await abrir(lead({ etapa: 'proposta', negociacao: 'analise_credito' }));
    expect(faixa()[0].props.accessibilityLabel).toBe(
      'Etapa do lead: Em negociação, Análise de crédito, depois, Venda',
    );
  });

  it('a última não tem depois, e a situação só vale em negociação', async () => {
    await abrir(lead({ etapa: 'venda', negociacao: 'reserva' }));
    expect(faixa()[0].props.accessibilityLabel).toBe('Etapa do lead: Venda');
  });

  it('uma etapa que esta versão não conhece não mostra faixa', () => {
    act(() => {
      tree = create(<EtapaFaixa etapa="nova_etapa" negociacao={null} />);
    });
    expect(tree.toJSON()).toBeNull();
  });
});

describe('próxima ação', () => {
  it('agendar abre o fluxo da visita', async () => {
    await abrir(lead({ motivo: 'responder' }));
    await tocar('Agendar visita');
    expect(mockAbrirFluxo).toHaveBeenCalledWith('agendar', { conversationId: 20 });
    expect(mockFoco).not.toHaveBeenCalled();
  });

  it('retomar contato volta para a Conversa com o campo de resposta em foco', async () => {
    await abrir(lead());
    await tocar('Ficha');
    expect(textos()).not.toContain('mensagens');
    // The chat of a lead whose last message is a call opens on the private note.
    await fazer(() => void mockStore.dispatch(togglePrivateMessage(true)));

    await tocar('Retomar contato');
    expect(textos()).toContain('mensagens');
    expect(mockFoco).toHaveBeenCalledTimes(1);
    expect(mockStore.getState().sendMessage.isPrivateMessage).toBe(false);
    expect(mockAbrirFluxo).not.toHaveBeenCalled();

    await tocar('Retomar contato');
    expect(mockFoco).toHaveBeenCalledTimes(2);
  });

  it('com a janela fechada abre os templates', async () => {
    await abrir(lead(), { naLoja: conversa({ can_reply: false }), inbox: COM_TEMPLATES });
    await tocar('Retomar contato');

    expect(rotas()).toEqual(['Tab', 'ChatScreen', 'MetaTemplatePicker']);
    expect(navegacao.getCurrentRoute()?.params).toEqual({ conversationId: 20, inboxId: 5 });
    expect(mockFoco).not.toHaveBeenCalled();
  });

  it('com a janela fechada e sem templates, avisa', async () => {
    await abrir(lead(), { naLoja: conversa({ can_reply: false }) });
    await tocar('Retomar contato');

    expect(avisos()).toEqual([
      'A janela de 24 h do WhatsApp fechou. Envie um template para retomar o contato.',
    ]);
    expect(rotas()).toEqual(['Tab', 'ChatScreen']);
    expect(mockFoco).not.toHaveBeenCalled();
  });

  it('com os templates negados a este usuário, avisa', async () => {
    await abrir(lead(), { naLoja: conversa({ can_reply: false }), inbox: COM_TEMPLATES });
    await fazer(
      () =>
        void mockStore.dispatch({
          type: metaTemplateActions.fetchTemplates.rejected.type,
          meta: { arg: 5 },
          payload: { inboxId: 5, status: 403 },
          error: {},
        }),
    );
    await tocar('Retomar contato');
    expect(avisos()).toHaveLength(1);
    expect(rotas()).toEqual(['Tab', 'ChatScreen']);
  });

  it('em caixa sem janela vale o que o servidor diz', async () => {
    await abrir(lead(), { inbox: { id: 5, channel_type: 'Channel::Api' } });
    await tocar('Retomar contato');
    expect(mockFoco).toHaveBeenCalledTimes(1);
  });
});

describe('abas', () => {
  const abas = () =>
    tocaveis()
      .filter(({ props }) => props.accessibilityRole === 'tab')
      .map(no => [textos(no).join(''), no.props.accessibilityState.selected]);

  it('troca sem desmontar a conversa, para não perder o rascunho', async () => {
    await abrir(lead());
    expect(abas()).toEqual([
      ['Conversa', true],
      ['Ficha', false],
    ]);

    await tocar('Ficha');
    expect(abas()).toEqual([
      ['Conversa', false],
      ['Ficha', true],
    ]);
    expect(textos()).not.toContain('mensagens');
    expect(textos()).toContain('Para morar. Queria com vaga coberta');

    await tocar('Conversa');
    expect(textos()).toContain('mensagens');
    expect(textos()).not.toContain('Para morar. Queria com vaga coberta');
    expect(mockMontagens).toEqual(['chat 20']);
  });

  it('mostra o pedido de aprovação só na caixa comercial', async () => {
    await abrir(lead(), { inbox: COMERCIAL });
    expect(textos()).toContain('pedido de aprovação');
    act(() => tree.unmount());
    await abrir(lead());
    expect(textos()).not.toContain('pedido de aprovação');
  });
});

describe('com o teclado aberto', () => {
  it('ficam só nome, ligação e a conversa, sem desmontar nada', async () => {
    await abrir(lead(), { inbox: COMERCIAL });
    await teclado(true);

    expect(textos()).toEqual(['Marina Duarte', 'mensagens']);
    expect(rotulos()).toEqual(['Voltar', 'Ligar']);
    expect(faixa()).toEqual([]);

    await teclado(false);
    expect(textos()).toContain('Jardim Aurora');
    expect(faixa()).toHaveLength(1);
    expect(mockMontagens).toEqual(['chat 20']);
  });
});

describe('lead com a IA', () => {
  it('mostra só o resumo, sem pedir a conversa', async () => {
    await abrir(COM_IA, { naLoja: null });

    expect(textos()).toEqual([
      'Marina Duarte',
      'Jardim Aurora',
      'Com a IA há 2 dias',
      'Para morar. Queria com vaga coberta',
      'A IA está aquecendo este lead. Se ele responder, volta para você.',
    ]);
    expect(rotulos()).toEqual(['Voltar']);
    expect(pedidos).toEqual([]);
  });

  it('nem com a conversa na memória há como ligar', async () => {
    await abrir(COM_IA);
    expect(rotulos()).toEqual(['Voltar']);
    expect(textos()).not.toContain('mensagens');
  });

  it('a notificação que o abriu é marcada como lida', async () => {
    await abrir(COM_IA, { naLoja: null, pelaPush: true });
    expect(pedidos).toEqual([
      'POST notifications/read_all {"primary_actor_id":900,"primary_actor_type":"Conversation"}',
    ]);
  });

  it('se volta para o corretor com a tela aberta, a conversa abre', async () => {
    await abrir(COM_IA, { naLoja: null });
    await lista(lead());
    expect(buscas()).toBe(1);
    expect(textos()).toContain('mensagens');
    expect(avisos()).toEqual([]);
  });

  it('se vai para a IA com a conversa aberta, fecha sem aviso', async () => {
    await abrir(lead());
    await lista(COM_IA);
    expect(rotas()).toEqual(['Tab']);
    expect(avisos()).toEqual([]);
  });
});

describe('sair da carteira', () => {
  it('fora da lista, avisa e volta', async () => {
    await abrir(lead());
    await lista(lead({ id: 21, display_id: 21 }));

    expect(avisos()).toEqual([SAIU]);
    expect(rotas()).toEqual(['Tab']);
  });

  it('com uma tela do lead por cima, fecha as duas', async () => {
    await abrir(lead());
    await fazer(() => navegacao.dispatch(StackActions.push('ContactDetails')));
    await lista();
    expect(rotas()).toEqual(['Tab']);
    expect(avisos()).toEqual([SAIU]);
  });

  // A call or a push opened another one: the notice would seem to speak of that one.
  it('com outra conversa por cima, sai de baixo dela sem avisar', async () => {
    await abrir(lead());
    await fazer(() => navegacao.dispatch(StackActions.push('ContactDetails')));
    await fazer(() => navegacao.dispatch(StackActions.push('ChatScreen', { conversationId: 30 })));
    await lista();

    expect(rotas()).toEqual(['Tab', 'ChatScreen']);
    expect(navegacao.getCurrentRoute()?.params).toEqual({ conversationId: 30 });
    expect(avisos()).toEqual([]);
  });

  it('aberto por push, sem nada embaixo, vai para a tela inicial', async () => {
    await abrir(lead(), { pelaPush: true });
    await lista();
    expect(rotas()).toEqual(['Tab']);
  });

  // Sending a template holds its screen until the answer.
  it('se a tela de cima segura a saída, sai quando ela liberar, sem repetir o aviso', async () => {
    await abrir(lead());
    await fazer(() => navegacao.dispatch(StackActions.push('MetaTemplateFill')));
    segura = true;
    await lista();
    expect(rotas()).toEqual(['Tab', 'ChatScreen', 'MetaTemplateFill']);

    segura = false;
    await fazer(() => navegacao.dispatch(StackActions.pop()));
    expect(rotas()).toEqual(['Tab']);
    expect(avisos()).toEqual([SAIU]);
  });

  it('o erro da lista não fecha nada', async () => {
    await abrir(lead());
    await fazer(() => void mockStore.dispatch({ type: fetchLeads.rejected.type, error: {} }));
    expect(rotas()).toEqual(['Tab', 'ChatScreen']);
    expect(textos()).toContain('mensagens');
  });

  // Passing to the IA and discarding close the screen themselves, before the list knows.
  it('fechada por uma ação, não avisa nem volta duas vezes', async () => {
    let sair!: ReturnType<typeof useSairDoLead>;
    const Botao = () => {
      sair = useSairDoLead();
      return null;
    };
    const Tela = (props: object) => (
      <LeadScreen
        {...(props as React.ComponentProps<typeof LeadScreen>)}
        situacao="lead"
        ficha={<Botao />}
      />
    );
    await abrir(lead(), { tela: Tela, embaixo: ['Tab', 'ContactDetails'] });
    await fazer(() => {
      sair();
      sair(SAIU);
      chegarLeads(COM_IA);
    });
    expect(rotas()).toEqual(['Tab', 'ContactDetails']);
    expect(avisos()).toEqual([]);
  });

  it('o botão de voltar volta para a lista, ou para a tela inicial', async () => {
    await abrir(lead());
    await tocar('Voltar');
    expect(rotas()).toEqual(['Tab']);
    act(() => tree.unmount());

    await abrir(lead(), { pelaPush: true });
    await tocar('Voltar');
    expect(rotas()).toEqual(['Tab']);
    expect(avisos()).toEqual([]);
  });
});

describe('sair pela conversa, antes da lista', () => {
  it('com outro corretor, some na hora, avisa, volta e recarrega a lista', async () => {
    await abrir(lead());
    await mudar(de(8));

    expect(avisos()).toEqual([SAIU]);
    expect(rotas()).toEqual(['Tab']);
    expect(reloadNow).toHaveBeenCalledTimes(1);

    await lista();
    expect(avisos()).toEqual([SAIU]);
  });

  it('a corrida que passou, mesmo sem dono novo, também fecha', async () => {
    await abrir(lead({ em_corrida: true }), { naLoja: conversa({ status: 'pending' }) });
    expect(textos()).toContain('mensagens');
    await mudar({ ...de(null), status: 'pending' });
    expect(avisos()).toEqual([SAIU]);
    expect(rotas()).toEqual(['Tab']);
  });

  it.each([
    ['sem dono', de(null)],
    ['com o robô, que não é corretor', de(8, 'AgentBot')],
    ['com o robô de mesmo número que o corretor', de(7, 'AgentBot')],
    ['pendente', { status: 'pending' }],
  ])('%s: some na hora e espera a lista dizer', async (_, extra) => {
    reloadNow.mockReturnValue(new Promise(() => {}));
    await abrir(lead());
    await mudar(extra);

    expect(mockMontagens).toEqual(['chat 20', 'fim do chat']);
    expect(rotulos()).toEqual(['Voltar']);
    expect(carregando()).toBe(true);
    expect(avisos()).toEqual([]);
    expect(rotas()).toEqual(['Tab', 'ChatScreen']);
    expect(reloadNow).toHaveBeenCalledTimes(1);

    await lista(COM_IA);
    expect(rotas()).toEqual(['Tab']);
    expect(avisos()).toEqual([]);
  });

  it('reabre quando a conversa volta a ser dele', async () => {
    reloadNow.mockReturnValue(new Promise(() => {}));
    await abrir(lead());
    await mudar(de(null));
    await mudar({});
    expect(textos()).toContain('mensagens');
    expect(carregando()).toBe(false);
  });

  it('se a lista diz que é dele e a conversa que não, não espera para sempre', async () => {
    await abrir(lead());
    respostas['conversations/20'] = conversa(de(null));
    await mudar(de(null));

    expect(carregando()).toBe(false);
    expect(textos()).toContain(NAO_ABRIU);

    respostas['conversations/20'] = conversa();
    await tocar('Tentar de novo');
    expect(textos()).toContain('mensagens');
  });
});

describe('cópia da conversa na memória', () => {
  it('abre na hora e é pedida de novo uma vez', async () => {
    respostas['conversations/20'] = conversa({ can_reply: false });
    await abrir(lead());
    expect(buscas()).toBe(1);
    expect(textos()).toContain('Janela fechada · só template');
    expect(mockMontagens).toEqual(['chat 20']);
  });

  it('a do corretor anterior não fecha o lead que acabou de chegar', async () => {
    respostas['conversations/20'] = conversa();
    await abrir(lead({ em_corrida: true }), { naLoja: conversa(de(8)) });
    expect(textos()).toContain('mensagens');
    expect(avisos()).toEqual([]);
    expect(rotas()).toEqual(['Tab', 'ChatScreen']);
  });

  it('sem cópia, é pedida uma vez só', async () => {
    await abrir(lead(), { naLoja: null });
    expect(buscas()).toBe(1);
    expect(textos()).toContain('mensagens');
  });
});

describe('enquanto a conversa não chega', () => {
  it('mostra o topo e que está abrindo, sem o que depende dela', async () => {
    respostas['conversations/20'] = new Promise(() => {});
    await abrir(lead(), { naLoja: null });

    expect(tree.root.findByType(ActivityIndicator).props.accessibilityLabel).toBe('Abrindo o lead');
    expect(textos()).toEqual(['Marina Duarte', 'Jardim Aurora', 'Volta para a IA em 3 h']);
    expect(rotulos()).toEqual(['Voltar']);
  });

  it('a falha oferece tentar de novo e voltar', async () => {
    delete respostas['conversations/20'];
    await abrir(lead(), { naLoja: null });
    expect(textos()).toContain(NAO_ABRIU);

    respostas['conversations/20'] = conversa();
    await tocar('Tentar de novo');
    expect(textos()).toContain('mensagens');
    expect(textos()).not.toContain(NAO_ABRIU);
  });

  it('a falha deixa voltar ao quadro', async () => {
    delete respostas['conversations/20'];
    await abrir(lead(), { naLoja: null });
    await tocar('Voltar ao quadro');
    expect(rotas()).toEqual(['Tab']);
  });
});

describe('janela no tempo', () => {
  const passar = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

  it('quando vence no relógio, pede a conversa uma vez', async () => {
    await abrir(lead());
    pedidos.splice(0);
    await passar(2 * HORA + 60_000);
    expect(textos()).toContain('Janela fechada · só template');
    expect(buscas()).toBe(1);

    await passar(10 * 60_000);
    expect(buscas()).toBe(1);
  });

  it('a que reabriu com a tela aberta também vence', async () => {
    await abrir(lead(), { naLoja: conversa({ can_reply: false }) });
    await mudar({ can_reply: true });
    expect(textos()).toContain('Janela aberta · fecha em 2 h');
    pedidos.splice(0);
    await passar(2 * HORA + 60_000);
    expect(buscas()).toBe(1);
  });

  it('fechada pelo servidor, não pede de novo', async () => {
    await abrir(lead());
    pedidos.splice(0);
    await mudar({ can_reply: false });
    expect(textos()).toContain('Janela fechada · só template');
    expect(buscas()).toBe(0);
  });
});

describe('volta ao app', () => {
  const ir = (...estados: AppStateStatus[]) =>
    act(async () => {
      estados.forEach(estado => {
        AppState.currentState = estado;
        ouvintesDoApp.forEach(ouvir => ouvir(estado));
      });
    });
  let ouvintesDoApp: ((estado: AppStateStatus) => void)[];
  beforeEach(() => {
    ouvintesDoApp = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_, ouvir) => {
      ouvintesDoApp.push(ouvir as (estado: AppStateStatus) => void);
      return { remove: () => void ouvintesDoApp.splice(ouvintesDoApp.indexOf(ouvir as never), 1) };
    });
  });
  afterEach(() => jest.restoreAllMocks());

  // In background the socket misses what the lead wrote, which moves the window.
  it('do segundo plano pede a conversa de novo', async () => {
    await abrir(lead());
    pedidos.splice(0);
    await ir('inactive', 'active');
    expect(buscas()).toBe(0);
    await ir('inactive', 'background', 'active');
    expect(buscas()).toBe(1);
  });
});
