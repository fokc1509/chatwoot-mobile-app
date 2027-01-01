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
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type AppStateStatus,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { RefsProvider } from '@/context';
import i18n from '@/i18n';
import { ConversationRoute } from '@/navigation/ConversationRoute';
import {
  AttendanceFlowProvider,
  type AttendanceFlowApi,
} from '@/screens/chat-screen/components/attendance/AttendanceFlowHost';
import { ConfirmModal } from '@/screens/chat-screen/components/attendance/ConfirmModal';
import { DiscardModal } from '@/screens/chat-screen/components/attendance/DiscardModal';
import { apiService } from '@/services/APIService';
import arqosInterfaceReducer, { setPreference } from '@/store/arqos-interface/arqosInterfaceSlice';
import assignableAgentReducer from '@/store/assignable-agent/assignableAgentSlice';
import authReducer from '@/store/auth/authSlice';
import contactReducer, { updateContact } from '@/store/contact/contactSlice';
import { conversationActions } from '@/store/conversation/conversationActions';
import conversationReducer, {
  addConversation,
  updateConversation,
} from '@/store/conversation/conversationSlice';
import sendMessageReducer, { togglePrivateMessage } from '@/store/conversation/sendMessageSlice';
import customAttributeReducer from '@/store/custom-attribute/customAttributeSlice';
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
import type { Contact } from '@/types';
import { transformConversation, transformInbox } from '@/utils/camelCaseKeys';
import { showToast } from '@/utils/toastUtils';

import { EtapaFaixa } from '../components/EtapaFaixa';
import { LeadHeader } from '../components/LeadHeader';
import { LembreteProvider } from '../components/LembreteHost';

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
jest.mock('@react-native-community/datetimepicker', () => ({ __esModule: true, default: 'Roda' }));
type FolhaProps = { children: React.ReactNode; onPresent: () => void; onDismiss: () => void };
/** `presa`: open when its component went away, which leaves it on the screen in iOS. */
const mockFolha: { subindo: boolean; presa: boolean; chegou?: () => void } = {
  subindo: false,
  presa: false,
};
jest.mock('@/components-next/common/sheet/Sheet', () => {
  const { forwardRef, useEffect, useImperativeHandle, useRef, useState } =
    jest.requireActual<typeof React>('react');
  const Sheet = forwardRef(({ children, onPresent, onDismiss }: FolhaProps, ref) => {
    const [aberta, setAberta] = useState(false);
    const naTela = useRef(false);
    // Like the one of iOS, ignores the request to close while it rises.
    const dismiss = () => {
      if (mockFolha.subindo) return;
      naTela.current = false;
      setAberta(false);
      onDismiss();
    };
    mockFolha.chegou = () => {
      mockFolha.subindo = false;
      onPresent();
    };
    const present = () => {
      naTela.current = true;
      setAberta(true);
    };
    useImperativeHandle(ref, () => ({ present, dismiss }));
    useEffect(() => () => void (mockFolha.presa = naTela.current), []);
    return aberta ? children : null;
  });
  return { Sheet };
});
jest.mock('@/screens/chat-screen/ChatScreen', () => {
  const { Text: T } = jest.requireActual('react-native');
  const ChatScreen = () => <T>tela da conversa</T>;
  return { __esModule: true, default: ChatScreen };
});

const mockFoco = jest.fn();
const mockMontagens: string[] = [];
/** How a button of a message opens a flow. */
const mockDoChat: { fluxo?: AttendanceFlowApi } = {};
jest.mock('@/screens/chat-screen/ChatWindow', () => {
  const { Text: T } = jest.requireActual('react-native');
  const { useEffect } = jest.requireActual<typeof React>('react');
  const { useChatWindowContext, useRefsContext } = jest.requireActual('@/context');
  const host = '@/screens/chat-screen/components/attendance/AttendanceFlowHost';
  const ChatWindow = ({ conversationId }: { conversationId: number }) => {
    mockDoChat.fluxo = jest.requireMock(host).useAttendanceFlow();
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
jest.mock('@/screens/chat-screen/components/attendance/AttendanceFlowHost', () => {
  const real = jest.requireActual('@/screens/chat-screen/components/attendance/AttendanceFlowHost');
  const { useMemo } = jest.requireActual<typeof React>('react');
  const useAttendanceFlow = () => {
    const { open } = real.useAttendanceFlow();
    return useMemo(
      () => ({
        open: (...pedido: unknown[]) => {
          mockAbrirFluxo(...pedido);
          open(...pedido);
        },
      }),
      [open],
    );
  };
  return { ...real, useAttendanceFlow };
});
/** The way out of the last lead screen, as an action in progress keeps it. */
const mockGuardada: { sair?: (aviso?: string) => void } = {};
jest.mock('../useSairDoLead', () => {
  const real = jest.requireActual('../useSairDoLead');
  return { useSairDoLead: () => (mockGuardada.sair = real.useSairDoLead()) };
});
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
const comConta: typeof authReducer = (state, action) =>
  action.type === 'test/conta' && state?.user
    ? { ...state, user: { ...state.user, account_id: 2 } }
    : authReducer(state, action);
const reducer = combineReducers({
  auth: comConta,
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
  contacts: contactReducer,
  customAttributes: customAttributeReducer,
});
const criarStore = (conta: object) => {
  const inicial = reducer(undefined, { type: 'init' });
  const acesso = { [`${SERVIDOR}|7|1`]: true };
  return configureStore({
    reducer,
    preloadedState: {
      ...inicial,
      auth: { ...inicial.auth, user: { id: 7, account_id: 1, accounts: [conta] } },
      arqosInterface: { access: acesso, preference: acesso },
    } as unknown as ReturnType<typeof reducer>,
  });
};
let mockStore: ReturnType<typeof criarStore>;
jest.mock('react-redux', () => ({ useStore: () => mockStore }));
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
  meta: {
    sender: { id: 1, email: 'marina@exemplo.com' },
    assignee: { id: 7 },
    assignee_type: 'User',
  },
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
const SILENCIOSO = { skipGlobalErrorHandler: true };
const configDasBuscas = () =>
  (apiService.get as jest.Mock).mock.calls
    .filter(([url]) => url === 'conversations/20')
    .map(([, config]) => config);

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

const MEDIDAS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, right: 0, bottom: 34, left: 0 },
};
const abrir = async (
  oLead: Lead,
  {
    naLoja = conversa() as object | null,
    inbox = WHATSAPP as object,
    pelaPush = false,
    embaixo = (pelaPush ? [] : ['Tab']) as (keyof Telas)[],
    conta = { id: 1, role: 'agent' } as object,
    erroDeAntes = false,
  } = {},
) => {
  if (respostas['conversations/20'] === A_DA_LOJA) {
    respostas['conversations/20'] = naLoja ?? conversa();
  }
  mockStore = criarStore(conta);
  mockStore.dispatch({ type: fetchLeads.pending.type, meta: { accountId: 1 } });
  chegarLeads(oLead);
  if (naLoja) mockStore.dispatch(addConversation(transformConversation(naLoja)));
  if (erroDeAntes) {
    mockStore.dispatch(
      conversationActions.fetchConversation.rejected(new Error('offline'), '', 99),
    );
  }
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
        <SafeAreaProvider initialMetrics={MEDIDAS}>
          <NavigationContainer
            ref={navegacao}
            initialState={{ routes: [...embaixo.map(name => ({ name })), aberta] }}>
            <AttendanceFlowProvider>
              <LembreteProvider>
                <Raiz.Navigator screenOptions={{ headerShown: false }}>
                  <Raiz.Screen name="Tab" component={Inicio} />
                  <Raiz.Screen name="ChatScreen" component={ConversationRoute as never} />
                  <Raiz.Screen name="ContactDetails" component={Outra} />
                  <Raiz.Screen name="MetaTemplatePicker" component={Outra} />
                  <Raiz.Screen name="MetaTemplateFill" component={Envio} />
                </Raiz.Navigator>
              </LembreteProvider>
            </AttendanceFlowProvider>
          </NavigationContainer>
        </SafeAreaProvider>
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
  Object.assign(mockFolha, { subindo: false, presa: false });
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

  it('em aguardando lançamento diz quando o lead volta, e só então', async () => {
    const lancamento_ate = '2027-02-23T12:00:00Z';
    await abrir(lead({ parado_em: 'aguardando_lancamento', lancamento_ate }));
    expect(textos()).toContain('Volta em 23/02');
    act(() => tree.unmount());

    await abrir(lead({ lancamento_ate }));
    expect(textos()).not.toContain('Volta em 23/02');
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

  it('"Mais ações" abre as ações do lead, das duas abas', async () => {
    await abrir(lead());
    await tocar('Mais ações');
    expect(rotulos()).toEqual(expect.arrayContaining(['Lembrar depois', 'Descartar']));
    await tocar('Lembrar depois');
    expect(rotulos()).not.toContain('Descartar');
    expect(pedidos).toContain('conversations/20/lembrete');

    await tocar('Ficha');
    await tocar('Mais ações');
    expect(rotulos()).toContain('Descartar');
  });

  // The actions are on the conversation: before it arrives there is none to take.
  it('sem a conversa não há "Mais ações"', async () => {
    respostas['conversations/20'] = new Promise(() => {});
    await abrir(lead(), { naLoja: null });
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
    expect(textos()).toContain('marina@exemplo.com');

    await tocar('Conversa');
    expect(textos()).toContain('mensagens');
    expect(textos()).not.toContain('marina@exemplo.com');
    expect(mockMontagens).toEqual(['chat 20']);
  });

  it('o prazo só é pedido com a Ficha aberta', async () => {
    const LEMBRETE = 'conversations/20/lembrete';
    respostas[LEMBRETE] = { prazo: { tipo: 'prazo', em: '2026-12-30T17:00:00Z' }, lembrete: null };
    await abrir(lead());
    expect(pedidos).not.toContain(LEMBRETE);
    await tocar('Ficha');
    expect(pedidos.filter(url => url === LEMBRETE)).toHaveLength(1);
    expect(textos()).toContain('Fale com o lead até quarta, 14h');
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
  it('ficam só nome, ligação, mais ações e a conversa, sem desmontar nada', async () => {
    await abrir(lead(), { inbox: COMERCIAL });
    await teclado(true);

    expect(textos()).toEqual(['Marina Duarte', 'mensagens']);
    expect(rotulos()).toEqual(['Voltar', 'Ligar', 'Mais ações']);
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
    await abrir(lead(), { embaixo: ['Tab', 'ContactDetails'] });
    await fazer(() => {
      mockGuardada.sair!();
      mockGuardada.sair!(SAIU);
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

// The modal of an action is above the navigator, and may call it when the lead is no longer there.
describe('a saída guardada de uma tela que já não está', () => {
  it('não fecha o lead que um push abriu na mesma rota', async () => {
    await abrir(lead());
    const { sair } = mockGuardada;
    await fazer(() => chegarLeads(lead(), lead({ id: 21, display_id: 21, nome: 'Rui Prado' })));
    await fazer(() => navegacao.navigate('ChatScreen', { conversationId: 21 }));
    expect(rotas()).toEqual(['Tab', 'ChatScreen']);
    await fazer(() => sair!(SAIU));

    expect(rotas()).toEqual(['Tab', 'ChatScreen']);
    expect(navegacao.getCurrentRoute()?.params).toEqual({ conversationId: 21 });
    expect(textos()).toContain('Rui Prado');
    expect(avisos()).toEqual([]);
  });

  it('nem entre a troca da rota e o desenho da tela nova', async () => {
    await abrir(lead());
    const { sair } = mockGuardada;
    await fazer(() => {
      navegacao.navigate('ChatScreen', { conversationId: 21 });
      sair!(SAIU);
    });
    expect(rotas()).toEqual(['Tab', 'ChatScreen']);
    expect(avisos()).toEqual([]);
  });

  it('não tira as telas de outros assuntos quando a rota já saiu', async () => {
    await abrir(lead(), { embaixo: ['Tab', 'ContactDetails'] });
    const { sair } = mockGuardada;
    await fazer(() => {
      navegacao.goBack();
      // Not drawn yet.
      sair!(SAIU);
    });
    await fazer(() => sair!(SAIU));
    expect(rotas()).toEqual(['Tab', 'ContactDetails']);
    expect(avisos()).toEqual([]);
  });

  it('não fecha a conversa de mesmo número em outra conta', async () => {
    await abrir(lead());
    const { sair } = mockGuardada;
    await fazer(() => void mockStore.dispatch({ type: 'test/conta' }));
    await fazer(() => sair!(SAIU));
    expect(rotas()).toEqual(['Tab', 'ChatScreen']);
    expect(avisos()).toEqual([]);
  });
});

describe('"Mais ações" aberta quando a tela muda', () => {
  const abrirFolha = async () => {
    await abrir(lead());
    await fazer(() => chegarLeads(lead(), lead({ id: 21, display_id: 21, nome: 'Rui Prado' })));
    await tocar('Mais ações');
    expect(rotulos()).toContain('Descartar');
  };
  const mudancas: [string, () => unknown][] = [
    [
      'um push abre outro lead na mesma rota',
      () => navegacao.navigate('ChatScreen', { conversationId: 21 }),
    ],
    ['a conta muda', () => mockStore.dispatch({ type: 'test/conta' })],
    ['a tela sai', () => navegacao.goBack()],
    ['outra tela vem por cima', () => navegacao.dispatch(StackActions.push('ContactDetails'))],
    [
      'a conversa deixa de ser dele',
      () => mockStore.dispatch(updateConversation(transformConversation(conversa(de(null))))),
    ],
  ];

  it.each(mudancas)('fecha: %s', async (_, mudou) => {
    await abrirFolha();
    await fazer(() => void mudou());
    expect(rotulos()).not.toContain('Descartar');
    expect(mockFolha.presa).toBe(false);
    expect(mockAbrirFluxo).not.toHaveBeenCalled();
  });

  it.each(mudancas)('fecha ao terminar de subir: %s', async (_, mudou) => {
    mockFolha.subindo = true;
    await abrirFolha();
    await fazer(() => void mudou());
    expect(rotulos()).toContain('Descartar');
    await fazer(() => mockFolha.chegou!());
    expect(rotulos()).not.toContain('Descartar');
  });
});

describe('uma janela aberta quando a notificação abre outro lead', () => {
  const ERRO = 'Não foi possível executar a ação. Tente novamente.';
  const MOTIVO = 'o cliente viaja e volta em janeiro';
  const noTopo = (conversationId: number) =>
    fazer(() => navegacao.navigate('ChatScreen', { conversationId }));
  const janela = () => tree.root.findAllByType(Modal).find(({ props }) => props.visible);
  const titulo = () => janela() && textos(janela()!)[0];
  const naJanela = (rotulo: string) =>
    janela()!.find(no => no.props.text === rotulo && typeof no.type !== 'string').props;
  const apertar = (rotulo: string) => fazer(() => void naJanela(rotulo).onPress());
  const campo = () => janela()!.findByType(TextInput).props;
  const escrever = (texto: string) => fazer(() => void campo().onChangeText(texto));
  const comDois = async (extra: Partial<Lead> = {}) => {
    respostas['conversations/21'] = conversa({ id: 21 });
    await abrir(lead(extra));
    await fazer(() =>
      chegarLeads(lead(extra), lead({ id: 21, display_id: 21, nome: 'Rui Prado' })),
    );
  };
  const escolher = async (rotulo: string) => {
    await tocar('Mais ações');
    await tocar(rotulo);
    await fazer(() => void janela()!.props.onShow?.());
  };
  /** The next request waits for what is called with it. */
  const segurar = () => {
    let responder!: {
      sim: () => Promise<void>;
      nao: (status: number, data: object) => Promise<void>;
    };
    const envio = new Promise((sim, nao) => {
      responder = {
        sim: () => fazer(() => sim({ data: '' })),
        nao: (status, data) =>
          fazer(() => nao(Object.assign(new Error('HTTP'), { response: { status, data } }))),
      };
    });
    (apiService.post as jest.Mock).mockReturnValueOnce(envio);
    return responder;
  };
  const enviarManter = async (extra?: Partial<Lead>) => {
    await comDois(extra);
    await escolher('Manter lead');
    await escrever(MOTIVO);
    const resposta = segurar();
    await apertar('Manter lead');
    await noTopo(21);
    return resposta;
  };
  const enviarLembrete = async () => {
    await comDois();
    await escolher('Lembrar depois');
    await fazer(
      () =>
        void janela()!
          .findAll(no => no.props.accessibilityRole === 'radio' && !!no.props.onPress)[1]
          .props.onPress(),
    );
    const resposta = segurar();
    await apertar('Lembrar');
    await noTopo(21);
    return resposta;
  };

  it.each([
    'Lembrar depois',
    'Manter lead',
    'Aguardar lançamento',
    'Agendar visita',
    'Passar à IA',
  ])('%s fecha, sem enviar nada, e não com a notificação do próprio lead', async rotulo => {
    await comDois();
    await escolher(rotulo);
    const aberta = titulo();
    expect(aberta).toBeTruthy();
    await noTopo(20);
    await fazer(() => navegacao.dispatch(StackActions.push('ContactDetails')));
    expect(titulo()).toBe(aberta);

    await noTopo(21);
    expect(janela()).toBeUndefined();
    expect(pedidos.filter(pedido => pedido.startsWith('POST'))).toEqual([]);
    expect(avisos()).toEqual([]);

    // And the lead now on the screen has its own.
    await escolher(rotulo);
    expect(titulo()).toBe(aberta);
  });

  it('fecha também com a conversa por cima, em outra rota', async () => {
    await comDois();
    await escolher('Manter lead');
    await fazer(() => navegacao.dispatch(StackActions.push('ChatScreen', { conversationId: 21 })));
    expect(janela()).toBeUndefined();
  });

  it('aberta pela lista, só fecha se abrir uma conversa que não é a dela', async () => {
    await comDois();
    const { fluxo } = mockDoChat;
    await fazer(() => navegacao.goBack());
    expect(rotas()).toEqual(['Tab']);
    await fazer(() => fluxo!.open('ia', { conversationId: 20 }));
    await fazer(() => navegacao.navigate('ContactDetails'));
    await noTopo(20);
    expect(janela()).toBeDefined();
    await noTopo(21);
    expect(janela()).toBeUndefined();
  });

  it('na interface antiga, fica como sempre ficou', async () => {
    await comDois();
    await fazer(
      () => void mockStore.dispatch(setPreference({ key: `${SERVIDOR}|7|1`, on: false })),
    );
    await fazer(() => mockDoChat.fluxo!.open('ia', { conversationId: 20 }));
    await noTopo(21);
    expect(janela()).toBeDefined();
  });

  it('a ação já enviada é avisada, e não mexe na que se abriu depois', async () => {
    await comDois();
    await escolher('Passar à IA');
    const resposta = segurar();
    await fazer(() => void tree.root.findByType(ConfirmModal).props.onConfirm());
    await noTopo(21);
    expect(janela()).toBeUndefined();
    await escolher('Manter lead');
    await escrever(MOTIVO);

    await resposta.sim();
    expect(avisos()).toEqual(['Marina Duarte: Lead devolvido para a IA']);
    expect(campo()).toMatchObject({ value: MOTIVO, editable: true });
  });

  it.each([
    ['com a frase do servidor', 422, { error: 'Já há um pedido deste lead.' }],
    ['sem frase', 500, {}],
  ])('a recusa dela também é avisada, %s, e o motivo volta com o lead', async (...caso) => {
    const [, status, data] = caso;
    const resposta = await enviarManter();
    await resposta.nao(status, data);
    expect(avisos()).toEqual([`Marina Duarte: ${(data as { error?: string }).error ?? ERRO}`]);
    expect(janela()).toBeUndefined();

    await escolher('Manter lead');
    expect(campo().value).toBe('');
    await noTopo(20);
    await escolher('Manter lead');
    expect(campo().value).toBe(MOTIVO);
  });

  it('o motivo já recusado volta com o lead', async () => {
    await comDois();
    await escolher('Manter lead');
    await escrever(MOTIVO);
    const resposta = segurar();
    await apertar('Manter lead');
    await resposta.nao(422, { error: 'Já há um pedido deste lead.' });
    await noTopo(21);
    await noTopo(20);
    await escolher('Manter lead');
    expect(campo().value).toBe(MOTIVO);
  });

  it('o motivo de um lead não aparece em outro', async () => {
    respostas['conversations/21/attendance_action/status'] = {
      estado: 'x',
      pedido_vencido: 'O pedido deste lead venceu.',
    };
    const resposta = await enviarManter();
    await resposta.nao(500, {});
    await escolher('Manter lead');
    expect(textos(janela()!)).toContain('O pedido deste lead venceu.');
    await noTopo(20);
    await noTopo(21);
    await escolher('Manter lead');
    expect(campo().value).toBe('');
  });

  it('o lembrete já enviado é avisado e recarrega a lista', async () => {
    const resposta = await enviarLembrete();
    expect(janela()).toBeUndefined();
    reloadNow.mockClear();
    await resposta.sim();
    expect(avisos()).toEqual(['Marina Duarte: Lembrete marcado']);
    expect(reloadNow).toHaveBeenCalledTimes(1);
  });

  it('a recusa do lembrete também, sem mexer no que se abriu depois', async () => {
    const resposta = await enviarLembrete();
    await escolher('Lembrar depois');
    await resposta.nao(500, {});
    const frase = 'Não foi possível salvar o lembrete. Tente de novo.';
    expect(avisos()).toEqual([`Marina Duarte: ${frase}`]);
    expect(titulo()).toBe('Quando devemos lembrar você deste lead?');
    expect(textos(janela()!)).not.toContain(frase);
  });

  it('"Manter lead" aceito diz de quem é, quando a lista chega', async () => {
    const reloadUntil = jest.spyOn(leadReload, 'reloadUntil').mockImplementation(async () => {
      chegarLeads(
        lead({ coluna: 'parados', parado_em: 'adiados' }),
        lead({ id: 21, display_id: 21, nome: 'Rui Prado' }),
      );
    });
    const resposta = await enviarManter();
    await resposta.sim();
    expect(avisos()).toHaveLength(1);
    expect(avisos()[0]).toMatch(/^Marina Duarte: \S/);
    reloadUntil.mockRestore();
  });

  it('o nome vai com o aviso mesmo que o lead já tenha saído da lista', async () => {
    const resposta = await enviarManter();
    await lista(lead({ id: 21, display_id: 21, nome: 'Rui Prado' }));
    await resposta.nao(500, {});
    expect(avisos()).toEqual([`Marina Duarte: ${ERRO}`]);
  });

  it('sem nome conhecido, o aviso fica como está', async () => {
    const resposta = await enviarManter({ nome: null });
    await resposta.nao(500, {});
    expect(avisos()).toEqual([ERRO]);
  });

  it('de uma conversa fora da lista, vale o nome do contato', async () => {
    await comDois();
    const sender = { id: 3, name: 'Ana Reis' };
    await fazer(
      () =>
        void mockStore.dispatch(
          addConversation(transformConversation(conversa({ id: 30, meta: { sender } }))),
        ),
    );
    const { fluxo } = mockDoChat;
    await fazer(() => navegacao.goBack());
    await fazer(() => fluxo!.open('ia', { conversationId: 30 }));
    const resposta = segurar();
    await fazer(() => void tree.root.findByType(ConfirmModal).props.onConfirm());
    await noTopo(21);
    await resposta.nao(500, {});
    expect(avisos()).toEqual([`Ana Reis: ${ERRO}`]);
  });

  it('com a lista ou o próprio lead na tela, também', async () => {
    const naLista = await enviarManter();
    await fazer(() => navegacao.reset({ routes: [{ name: 'Tab' }] }));
    await naLista.nao(500, {});
    expect(avisos()).toEqual([ERRO]);

    act(() => tree.unmount());
    const noLead = await enviarLembrete();
    await noTopo(20);
    await noLead.sim();
    expect(avisos()).toEqual([ERRO, 'Lembrete marcado']);
  });

  it('na interface antiga, o aviso não leva nome', async () => {
    await comDois();
    await fazer(
      () => void mockStore.dispatch(setPreference({ key: `${SERVIDOR}|7|1`, on: false })),
    );
    await fazer(() => mockDoChat.fluxo!.open('ia', { conversationId: 20 }));
    const resposta = segurar();
    await fazer(() => void tree.root.findByType(ConfirmModal).props.onConfirm());
    await noTopo(21);
    await resposta.sim();
    expect(avisos()).toEqual(['Lead devolvido para a IA']);
  });

  it.each([
    ['ação', () => enviarManter()],
    ['o lembrete', enviarLembrete],
  ])('%s de outra conta não avisa', async (_, enviar) => {
    const resposta = await enviar();
    await fazer(() => mockStore.dispatch({ type: 'test/conta' }));
    await resposta.nao(500, {});
    expect(avisos()).toEqual([]);
  });

  it('"Manter lead" do lembrete não se abre sobre outro lead', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    respostas['conversations/20/lembrete'] = { prazo: { tipo: 'prazo', em: daqui(3) } };
    await comDois();
    await escolher('Lembrar depois');
    await fazer(
      () =>
        void janela()!
          .find(no => no.props.accessibilityRole === 'link' && !!no.props.onPress)
          .props.onPress(),
    );
    await noTopo(21);
    await act(async () => void (await jest.advanceTimersByTimeAsync(5000)));
    expect(janela()).toBeUndefined();
  });
});

describe('ações que tiram o lead', () => {
  const DEVOLVIDO = 'Lead devolvido para a IA';
  const DESCARTADO = 'Lead descartado';
  const PEDIDO = 'Descarte solicitado — aguardando aprovação';
  const ERRO = 'Não foi possível executar a ação. Tente novamente.';
  const SO_PEDE = { id: 1, role: 'agent', custom_role_id: 3, permissions: [] };

  const confirmar = {
    ia: () => tree.root.findByType(ConfirmModal).props.onConfirm(),
    discard: () =>
      tree.root.findByType(DiscardModal).props.onSubmit({
        step: 2,
        bucket: 'descartado',
        motivoKey: 'OUTRO',
        outroText: 'sem perfil',
      }),
  };
  const escolher = async (rotulo: string) => {
    await tocar('Mais ações');
    await tocar(rotulo);
  };
  let aceitar: () => Promise<void>;
  let recusar: () => Promise<void>;
  const enviar = async (qual: keyof typeof confirmar) => {
    const resposta = new Promise((sim, nao) => {
      aceitar = () => fazer(() => sim({ data: '' }));
      recusar = () =>
        fazer(() => nao(Object.assign(new Error('500'), { response: { status: 500, data: {} } })));
    });
    (apiService.post as jest.Mock).mockReturnValueOnce(resposta);
    await fazer(() => void confirmar[qual]());
  };
  const naTela = () => expect(rotas()).toEqual(['Tab', 'ChatScreen']);
  const naLista = () => expect(rotas()).toEqual(['Tab']);

  it.each([
    ['Passar à IA', 'ia', DEVOLVIDO, [COM_IA]],
    ['Descartar', 'discard', DESCARTADO, []],
  ] as const)('%s volta para a lista, e a lista que chega depois não avisa', async (...caso) => {
    const [rotulo, qual, aviso, depois] = caso;
    await abrir(lead());
    await escolher(rotulo);
    await enviar(qual);
    naTela();
    await aceitar();
    naLista();
    await lista(...depois);
    expect(avisos()).toEqual([aviso]);
  });

  it.each([
    ['a lista', () => lista()],
    ['a conversa', () => mudar(de(8))],
  ])('%s que chega antes da resposta não avisa', async (_, chegar) => {
    await abrir(lead());
    await escolher('Descartar');
    await enviar('discard');
    await chegar();
    naTela();
    expect(avisos()).toEqual([]);

    await aceitar();
    naLista();
    expect(avisos()).toEqual([DESCARTADO]);
  });

  it.each([
    ['a lista', () => lista()],
    ['a conversa', () => mudar(de(8))],
  ])('se a ação falha, o aviso d%s que ficou esperando aparece', async (_, chegar) => {
    await abrir(lead());
    await escolher('Descartar');
    await enviar('discard');
    await chegar();
    await recusar();
    naLista();
    expect(avisos()).toEqual([ERRO, SAIU]);
  });

  it('com a IA antes da resposta, fecha sem aviso e uma vez só', async () => {
    await abrir(lead(), { embaixo: ['Tab', 'ContactDetails'] });
    await escolher('Passar à IA');
    await enviar('ia');
    await lista(COM_IA);
    expect(rotas()).toEqual(['Tab', 'ContactDetails']);
    await aceitar();
    expect(rotas()).toEqual(['Tab', 'ContactDetails']);
    expect(avisos()).toEqual([DEVOLVIDO]);
  });

  it('a que só foi aberta não cala o aviso', async () => {
    await abrir(lead());
    await escolher('Descartar');
    await lista();
    naLista();
    expect(avisos()).toEqual([SAIU]);
  });

  it('a que falhou também não', async () => {
    await abrir(lead());
    await escolher('Descartar');
    await enviar('discard');
    await recusar();
    naTela();
    await lista();
    expect(avisos()).toEqual([ERRO, SAIU]);
  });

  it('o descarte que virou pedido fica na tela, e a saída de depois avisa', async () => {
    await abrir(lead(), { conta: SO_PEDE });
    await escolher('Descartar');
    await enviar('discard');
    await aceitar();
    naTela();
    expect(textos()).toContain('mensagens');
    await lista();
    naLista();
    expect(avisos()).toEqual([PEDIDO, SAIU]);
  });

  it('o botão de uma mensagem que descarta também volta para a lista sem aviso', async () => {
    await abrir(lead());
    const replayClick = { item: { title: 'Descartar', value: 'x', frame: 'y' }, messageId: 1 };
    await fazer(() => mockDoChat.fluxo!.open('discard', { conversationId: 20, replayClick }));
    await enviar('discard');
    await lista();
    expect(avisos()).toEqual([]);
    await aceitar();
    naLista();
    expect(avisos()).toEqual([DESCARTADO]);
  });

  it('as outras ações não fecham a tela', async () => {
    await abrir(lead({ motivo: 'visita_sem_data' }));
    await escolher('Voltar ao atendimento');
    await enviar('ia');
    await aceitar();
    naTela();
    expect(avisos()).toEqual(['Acompanhamento da visita encerrado.']);
  });

  it('a resposta que chega com outro lead na mesma rota não o fecha', async () => {
    await abrir(lead());
    await fazer(() => chegarLeads(lead(), lead({ id: 21, display_id: 21, nome: 'Rui Prado' })));
    await escolher('Passar à IA');
    await enviar('ia');
    await fazer(() => navegacao.navigate('ChatScreen', { conversationId: 21 }));
    await aceitar();
    naTela();
    expect(textos()).toContain('Rui Prado');
    expect(avisos()).toEqual([`Marina Duarte: ${DEVOLVIDO}`]);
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

  it('se não dá para pedir de novo, fica a cópia, sem o aviso geral de erro', async () => {
    delete respostas['conversations/20'];
    (apiService.get as jest.Mock).mockClear();
    await abrir(lead());
    expect(textos()).toContain('mensagens');
    expect(configDasBuscas()).toEqual([SILENCIOSO]);
  });

  it('sem cópia, é pedida uma vez só', async () => {
    await abrir(lead(), { naLoja: null });
    expect(buscas()).toBe(1);
    expect(textos()).toContain('mensagens');
  });
});

describe('contato na memória', () => {
  const MUDADO = 'novo@exemplo.com';
  const comEmail = (email: string) =>
    conversa({ meta: { ...conversa().meta, sender: { id: 1, email } } });
  const contato = (email: string) =>
    fazer(() => void mockStore.dispatch(updateContact({ id: 1, email } as Contact)));

  it('a cópia da conversa não desfaz o que um aviso de contato mudou', async () => {
    respostas['conversations/20'] = new Promise(() => {});
    await abrir(lead());
    await contato(MUDADO);
    await lista(COM_IA);
    await contato(MUDADO);
    await fazer(() => chegarLeads(lead()));
    await fazer(() => navegacao.navigate('ChatScreen', { conversationId: 20 }));
    await act(async () => void (await jest.advanceTimersByTimeAsync(50)));
    await tocar('Ficha');
    expect(textos()).toContain(MUDADO);
  });

  it('a conversa recarregada atualiza o contato guardado de outro dia', async () => {
    let responder!: (corpo: object) => void;
    respostas['conversations/20'] = new Promise(resolve => (responder = resolve));
    await abrir(lead());
    await contato('antigo@exemplo.com');
    await tocar('Ficha');
    expect(textos()).toContain('antigo@exemplo.com');
    await fazer(() => responder(comEmail(MUDADO)));
    expect(textos()).toContain(MUDADO);
  });

  it('também quando a cópia era do corretor anterior', async () => {
    respostas['conversations/20'] = comEmail(MUDADO);
    await abrir(lead({ em_corrida: true }), { naLoja: conversa(de(8)) });
    await tocar('Ficha');
    expect(textos()).toContain(MUDADO);
    expect(mockStore.getState().contacts.entities[1]?.email).toBe(MUDADO);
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

  it('o erro de outra conversa não é desta, nem no primeiro quadro', async () => {
    respostas['conversations/20'] = new Promise(() => {});
    const desenhado = jest.spyOn(i18n, 't');
    await abrir(lead(), { naLoja: null, erroDeAntes: true });
    expect(desenhado).toHaveBeenCalledWith('ARQOS_LEADS.PAINEL.CARREGANDO');
    expect(desenhado).not.toHaveBeenCalledWith('ARQOS_LEADS.PAINEL.NAO_ABRIU');
    desenhado.mockRestore();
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
    (apiService.get as jest.Mock).mockClear();
    await passar(2 * HORA + 60_000);
    expect(textos()).toContain('Janela fechada · só template');
    expect(buscas()).toBe(1);
    expect(configDasBuscas()).toEqual([SILENCIOSO]);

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
    expect(configDasBuscas().pop()).toEqual(SILENCIOSO);
  });

  it('pede a lista antes, e a conversa só se ainda puder abrir', async () => {
    await abrir(lead());
    pedidos.splice(0);
    let responder!: () => void;
    reloadNow.mockReturnValue(new Promise<void>(resolve => (responder = resolve)));
    await ir('background', 'active');
    expect(reloadNow).toHaveBeenCalledTimes(1);
    expect(buscas()).toBe(0);

    // In the same turn, as the real reload does: the screen has not been drawn again yet.
    await fazer(() => {
      chegarLeads(COM_IA);
      responder();
    });
    expect(buscas()).toBe(0);
    expect(rotas()).toEqual(['Tab']);
    expect(avisos()).toEqual([]);
  });
});
