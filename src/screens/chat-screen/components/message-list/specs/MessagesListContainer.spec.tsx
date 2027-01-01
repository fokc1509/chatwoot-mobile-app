import { combineReducers, configureStore } from '@reduxjs/toolkit';
import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { ChatWindowProvider, RefsProvider } from '@/context';
import { apiService } from '@/services/APIService';
import arqosInterfaceReducer from '@/store/arqos-interface/arqosInterfaceSlice';
import authReducer from '@/store/auth/authSlice';
import participantReducer from '@/store/conversation-participant/conversationParticipantSlice';
import conversationReducer, {
  addConversation,
  addOrUpdateMessage,
} from '@/store/conversation/conversationSlice';
import sendMessageReducer from '@/store/conversation/sendMessageSlice';
import inboxReducer from '@/store/inbox/inboxSlice';
import type { Message } from '@/types';
import { transformConversation, transformMessage } from '@/utils/camelCaseKeys';
import { socketConnection } from '@/utils/socketConnection';

import { MessagesList } from '../MessagesList';
import { MessagesListContainer } from '../MessagesListContainer';

// Real store, reducers, actions and services, over a server that pages as Chatwoot does: what is
// checked is which messages end up in the chat, and what is asked for.
jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn(), post: jest.fn() } }));
jest.mock('react-native-reanimated', () => ({ useSharedValue: (value: unknown) => ({ value }) }));
jest.mock('../MessagesList', () => ({ MessagesList: () => null }));
jest.mock('react-native-keyboard-controller', () => ({ KeyboardGestureArea: 'View' }));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
jest.mock('@/navigation/split/usePaneRightInset', () => ({ usePaneRightInset: () => 0 }));
jest.mock('@/utils', () => ({
  getGroupedMessages: jest.requireActual('@/utils/conversationUtils').getGroupedMessages,
  isAnEmailChannel: () => false,
}));
let mockRota = 'ChatScreen';
jest.mock('@/utils/navigationUtils', () => ({ getCurrentRouteName: () => mockRota }));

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
const reducer = combineReducers({
  auth: authReducer,
  settings: (state = { installationUrl: SERVIDOR }) => state,
  arqosInterface: arqosInterfaceReducer,
  conversations: conversationReducer,
  sendMessage: sendMessageReducer,
  inboxes: inboxReducer,
  conversationParticipants: participantReducer,
});
const criarStore = (nova: boolean) => {
  const inicial = reducer(undefined, { type: 'init' });
  const acesso = { [`${SERVIDOR}|7|1`]: nova };
  return configureStore({
    reducer,
    preloadedState: {
      ...inicial,
      auth: { ...inicial.auth, user: { id: 7, account_id: 1 } },
      arqosInterface: { access: acesso, preference: acesso },
    } as unknown as ReturnType<typeof reducer>,
  });
};

const entre = (de: number, ate: number) =>
  Array.from({ length: Math.max(ate - de + 1, 0) }, (_, i) => de + i);
const fala = (id: number, conteudo = `fala ${id}`) => ({
  id,
  content: conteudo,
  message_type: 0,
  content_type: 'text',
  created_at: 1_700_000_000 + id * 60,
  conversation_id: 20,
});
/** A message that is not on the server yet: a uuid for an id, as `createPendingMessage` gives it. */
const local = (id: string, status: 'failed' | 'progress', depoisDe: number) =>
  ({
    id,
    echoId: id,
    content: id,
    messageType: 1,
    status,
    createdAt: 1_700_000_000 + depoisDe * 60 + 1,
    conversationId: 20,
  }) as unknown as Message;

let noServidor: number[];
let foraDoAr: boolean;
let pedidos: { params: object; silencioso: boolean }[];
/** While it is set, the answers wait: each was read from the server when it was asked for. */
let presas: (() => void)[] | null;
const soltar = (qual: number) => act(async () => presas![qual]());
const responder = async (
  url: string,
  config: { params?: object; skipGlobalErrorHandler?: true },
) => {
  if (url !== 'conversations/20/messages') return { data: [] };
  const params = (config.params ?? {}) as { before?: number; after?: number };
  pedidos.push({ params, silencioso: !!config.skipGlobalErrorHandler });
  if (foraDoAr) throw new Error('offline');
  const pagina =
    params.after === undefined
      ? noServidor.filter(id => params.before === undefined || id < params.before).slice(-20)
      : noServidor.filter(id => id > params.after!).slice(0, 100);
  const resposta = { data: { meta: {}, payload: pagina.map(id => fala(id)) } };
  if (presas) await new Promise<void>(resolve => presas!.push(resolve));
  return resposta;
};

let tree: ReactTestRenderer;
const abrirSemEsperar = async (nova: boolean, naMemoria: Message[], messageId?: number) => {
  mockStore = criarStore(nova);
  const conversa = transformConversation({ id: 20, inbox_id: 5, meta: {}, messages: [] } as never);
  mockStore.dispatch(addConversation({ ...conversa, messages: naMemoria }));
  await act(async () => {
    tree = create(
      <RefsProvider>
        <ChatWindowProvider conversationId={20} messageId={messageId}>
          <MessagesListContainer />
        </ChatWindowProvider>
      </RefsProvider>,
    );
  });
};
const abrir = async (...de: Parameters<typeof abrirSemEsperar>) => {
  await abrirSemEsperar(...de);
  await act(async () => void tree.root.findByType(MessagesList).props.setFlashListReady(true));
};
const copia = (...ids: number[]) => ids.map(id => transformMessage(fala(id) as never));
const subir = () => act(async () => void tree.root.findByType(MessagesList).props.onEndReached());
const subirTudo = async () => {
  for (let vez = 0; vez < 8; vez += 1) await subir();
};
const chegar = (id: number, extra: object = {}) =>
  act(async () => void mockStore.dispatch(addOrUpdateMessage({ ...copia(id)[0], ...extra })));
/** The server has up to `ultima`, and the socket brings the ones from `primeira` on. */
const aoVivo = async (primeira: number, ultima: number) => {
  for (const id of entre(primeira, ultima)) {
    noServidor = entre(1, id);
    await chegar(id);
  }
};
const conectar = () => act(async () => socketConnection.set(true));
const cair = () => act(async () => socketConnection.set(false));
/** What the chat draws, from the oldest to the newest. */
const naTela = () =>
  (tree.root.findByType(MessagesList).props.messages as (Message | { date: string })[])
    .filter((item): item is Message => !('date' in item))
    .map(({ id }) => id)
    .reverse();

let ouvintes: ((estado: AppStateStatus) => void)[];
const ir = async (...estados: AppStateStatus[]) => {
  for (const estado of estados) {
    AppState.currentState = estado;
    await act(async () => [...ouvintes].forEach(ouvir => ouvir(estado)));
  }
};
const voltarAoApp = () => ir('background', 'active');

beforeEach(() => {
  jest.clearAllMocks();
  mockRota = 'ChatScreen';
  noServidor = entre(1, 100);
  foraDoAr = false;
  pedidos = [];
  presas = null;
  ouvintes = [];
  AppState.currentState = 'active';
  socketConnection.set(true);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, ouvir) => {
    ouvintes.push(ouvir as (estado: AppStateStatus) => void);
    return { remove: () => void (ouvintes = ouvintes.filter(outro => outro !== ouvir)) } as never;
  });
  (apiService.get as jest.Mock).mockImplementation(responder);
  (apiService.post as jest.Mock).mockResolvedValue({ data: {} });
});
afterEach(() => {
  act(() => tree.unmount());
  jest.restoreAllMocks();
});

describe('interface nova, aberta com uma cópia antiga', () => {
  it('a primeira página toma o lugar dela, e subindo nada falta', async () => {
    await abrir(true, copia(...entre(1, 5)));
    expect(naTela()).toEqual(entre(81, 100));
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 100));
  });

  it('nem quando o socket já trouxe as últimas para a cópia', async () => {
    await abrir(true, copia(...entre(1, 5), ...entre(81, 100)));
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 100));
  });

  it('o que não chegou ao servidor fica, e não atrapalha as páginas antigas', async () => {
    const falhou = local('falhou', 'failed', 3);
    const enviando = local('enviando', 'progress', 100);
    await abrir(true, [...copia(...entre(1, 5)), falhou, enviando]);
    expect(naTela()).toEqual(['falhou', ...entre(81, 100), 'enviando']);

    await subirTudo();
    const esperado = [...entre(1, 3), 'falhou', ...entre(4, 100), 'enviando'];
    expect(naTela()).toEqual(esperado);
  });

  it('a que falhou na entrega está no servidor: vem na página dela', async () => {
    const [entrega] = copia(4);
    await abrir(true, [
      { ...entrega, status: 'failed', contentAttributes: { externalError: 'x' } } as Message,
    ]);
    expect(naTela()).toEqual(entre(81, 100));
  });

  it('a que chega enquanto a página vem fica', async () => {
    presas = [];
    await abrir(true, copia(...entre(1, 5)));
    await chegar(101);
    await soltar(0);
    expect(naTela()).toEqual(entre(81, 101));
  });

  it('sem rede mostra a cópia, e a próxima página toma o lugar dela', async () => {
    foraDoAr = true;
    await abrir(true, copia(...entre(1, 5), ...entre(81, 100)));
    expect(naTela()).toEqual([...entre(1, 5), ...entre(81, 100)]);

    foraDoAr = false;
    await voltarAoApp();
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 100));
  });
});

describe('interface nova, de volta ao app', () => {
  const abrirEsperar = async (ultima: number) => {
    await abrir(true, []);
    noServidor = entre(1, ultima);
  };

  it('com mais de uma página perdida, nada falta no meio', async () => {
    await abrirEsperar(150);
    await voltarAoApp();
    expect(naTela()).toEqual(entre(131, 150));
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 150));
  });

  it('nem quando o socket trouxe a última antes da página', async () => {
    await abrirEsperar(150);
    presas = [];
    await ir('background');
    await chegar(150);
    await ir('active');
    await soltar(0);
    presas = null;
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 150));
  });

  it('com pouco perdido, o que já estava carregado continua', async () => {
    await abrir(true, []);
    await subir();
    noServidor = entre(1, 110);
    await voltarAoApp();
    expect(naTela()).toEqual(entre(61, 110));
  });

  it('a página antiga pedida antes não volta depois da troca', async () => {
    await abrirEsperar(150);
    presas = [];
    await subir();
    await voltarAoApp();
    await soltar(1);
    await soltar(0);
    presas = null;
    expect(naTela()).toEqual(entre(131, 150));
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 150));
  });

  it('com outra tela por cima também busca, e sem o aviso geral de erro', async () => {
    await abrirEsperar(150);
    pedidos.splice(0);
    mockRota = 'MetaTemplatePicker';
    await voltarAoApp();
    expect(pedidos).toEqual([{ params: {}, silencioso: true }]);
    expect(naTela()).toEqual(entre(131, 150));
  });
});

describe('interface nova, quando as mensagens podem ter faltado', () => {
  /** Each is the newest page: the number of them asked for. */
  const paginasNovas = () => pedidos.filter(({ params }) => !('before' in params)).length;

  it('a volta que falha é pedida de novo quando a conexão volta', async () => {
    await abrir(true, []);
    noServidor = entre(1, 110);
    await ir('background');
    await cair();
    foraDoAr = true;
    await ir('active');
    foraDoAr = false;
    await conectar();
    await aoVivo(111, 111);
    expect(naTela()).toEqual(entre(81, 111));
  });

  it('e, sem aviso de conexão, a próxima volta ainda sabe desde onde faltou', async () => {
    await abrir(true, []);
    noServidor = entre(1, 110);
    foraDoAr = true;
    await voltarAoApp();
    foraDoAr = false;
    await aoVivo(111, 135);
    await voltarAoApp();
    expect(naTela()).toEqual(entre(116, 135));
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 135));
  });

  it('o socket que volta em segundo plano não esconde o que faltou', async () => {
    await abrir(true, []);
    await ir('background');
    await cair();
    await conectar();
    await aoVivo(121, 150);
    expect(paginasNovas()).toBe(1);
    await ir('active');
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 150));
  });

  it('aberta sem rede, se completa quando a conexão volta', async () => {
    await cair();
    foraDoAr = true;
    await abrir(true, copia(...entre(61, 70)));
    foraDoAr = false;
    await conectar();
    await aoVivo(101, 101);
    expect(naTela()).toEqual(entre(81, 101));
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 101));
  });

  it('a queda com o app na frente também', async () => {
    await abrir(true, []);
    await cair();
    noServidor = entre(1, 103);
    await conectar();
    expect(naTela()).toEqual(entre(81, 103));

    await cair();
    noServidor = entre(1, 150);
    await conectar();
    expect(naTela()).toEqual(entre(131, 150));
  });

  it('a conexão que cai sem aviso conta quando volta', async () => {
    await abrir(true, []);
    noServidor = entre(1, 150);
    await conectar();
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 150));
  });

  it('a resposta que chega depois de sair de novo não dá a falta por resolvida', async () => {
    await abrir(true, []);
    presas = [];
    noServidor = entre(1, 110);
    await voltarAoApp();
    await ir('background');
    await cair();
    await soltar(0);
    presas = null;
    await conectar();
    await aoVivo(131, 155);
    await ir('active');
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 155));
  });

  it('a página que chega com o socket fora ainda espera por ele', async () => {
    await cair();
    await abrir(true, []);
    // The answer of a message sent: it comes without the socket, after others that it did not bring.
    noServidor = entre(1, 150);
    await chegar(150);
    await conectar();
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 150));
  });

  it('pede uma por vez: a resposta da que foi trocada não entra', async () => {
    presas = [];
    await abrir(true, copia(...entre(1, 5)));
    noServidor = entre(1, 150);
    await voltarAoApp();
    await soltar(1);
    expect(naTela()).toEqual(entre(131, 150));
    await soltar(0);
    presas = null;
    expect(naTela()).toEqual(entre(131, 150));
    await subirTudo();
    expect(naTela()).toEqual(entre(1, 150));
  });

  it('e vale para a terceira, com a segunda ainda a caminho', async () => {
    presas = [];
    await abrir(true, []);
    await voltarAoApp();
    noServidor = entre(1, 150);
    await conectar();
    await soltar(2);
    await soltar(1);
    await soltar(0);
    expect(naTela()).toEqual(entre(131, 150));
  });

  it('a resposta que chega depois de fechar a conversa não entra', async () => {
    presas = [];
    noServidor = entre(1, 150);
    await abrir(true, copia(...entre(81, 100)));
    act(() => tree.unmount());
    await soltar(0);
    const guardadas = mockStore.getState().conversations.entities[20]!.messages;
    expect(guardadas.map(({ id }) => id)).toEqual(entre(81, 100));
  });

  it('a página não desfaz o que o socket mudou depois do pedido, e traz o que mudou antes', async () => {
    presas = [];
    const naMemoria = copia(...entre(81, 100));
    naMemoria[2] = { ...naMemoria[2], content: 'antiga' };
    await abrir(true, naMemoria);
    await chegar(95, { content: 'apagada' });
    await soltar(0);
    const conteudo = (id: number) =>
      mockStore.getState().conversations.entities[20]!.messages.find(m => m.id === id)?.content;
    expect(conteudo(95)).toBe('apagada');
    expect(conteudo(83)).toBe('fala 83');
  });

  it('a janela aberta pela busca continua na volta', async () => {
    await abrir(true, copia(...entre(1, 5)), 90);
    await subir();
    await subir();
    expect(naTela()).toEqual(entre(31, 100));
    noServidor = entre(1, 101);
    await voltarAoApp();
    expect(naTela()).toEqual(entre(31, 101));
  });

  it('a janela que não chega às últimas não esconde o que falta depois dela', async () => {
    noServidor = entre(1, 300);
    await abrir(true, [], 50);
    expect(naTela()).toEqual(entre(31, 150));
    await aoVivo(301, 301);
    // At the newest edge, the chat takes itself as complete.
    await act(async () => void tree.root.findByType(MessagesList).props.onStartReached());
    await voltarAoApp();
    expect(naTela()).toEqual(entre(282, 301));
    await subirTudo();
    expect(naTela()).toEqual(entre(122, 301));
  });

  it('a conexão que volta durante a busca não toma o lugar da janela', async () => {
    presas = [];
    await abrirSemEsperar(true, copia(...entre(1, 5)), 50);
    await conectar();
    expect(paginasNovas()).toBe(0);
    await soltar(0);
    presas = null;
  });

  it('a conversa curta fica inteira', async () => {
    noServidor = entre(1, 3);
    await abrir(true, copia(1));
    noServidor = entre(1, 12);
    await voltarAoApp();
    expect(naTela()).toEqual(entre(1, 12));
  });

  // Anything in any order: once all is back and the top is reached, nothing may be missing.
  it.each(entre(1, 40))('ao acaso (%i), no fim nada falta', async semente => {
    let passo = semente * 7919;
    const sorte = (ate: number) => {
      passo = (passo * 1103515245 + 12345) % 2147483648;
      return Math.floor((passo / 2147483648) * ate);
    };
    let ligado = true;
    await abrir(true, sorte(2) ? copia(...entre(1, 5), 90) : []);
    for (let vez = 0; vez < 30; vez += 1) {
      const novas = 1 + sorte(30);
      const ultima = noServidor.length;
      const acoes = [
        async () => {
          for (const id of entre(ultima + 1, ultima + novas)) {
            noServidor = entre(1, id);
            if (ligado) await chegar(id);
          }
        },
        async () => {
          ligado = false;
          await cair();
        },
        async () => {
          ligado = true;
          await conectar();
        },
        () => ir('background'),
        () => ir('active'),
        () => subir(),
        async () => void (foraDoAr = !foraDoAr),
        async () => void (presas = presas ?? []),
        async () => {
          const soltas = presas ?? [];
          presas = null;
          await act(async () => soltas.sort(() => sorte(3) - 1).forEach(soltarUma => soltarUma()));
        },
      ];
      await acoes[sorte(acoes.length)]();
    }
    const soltas = presas ?? [];
    presas = null;
    foraDoAr = false;
    await act(async () => soltas.forEach(soltarUma => soltarUma()));
    await ir('active');
    await conectar();
    for (let vez = 0; vez < 40; vez += 1) await subir();
    expect(naTela()).toEqual(entre(1, noServidor.length));
  });
});

// As it is today, hole included: the list of conversations of this interface brings new copies.
describe('interface antiga', () => {
  it('pede e junta as mensagens como sempre', async () => {
    await abrir(false, [...copia(...entre(1, 5)), local('falhou', 'failed', 3)]);
    const inicio = [...entre(1, 3), 'falhou', 4, 5];
    expect(naTela()).toEqual([...inicio, ...entre(81, 100)]);

    noServidor = entre(1, 150);
    mockRota = 'ContactDetails';
    await voltarAoApp();
    mockRota = 'ChatScreen';
    await voltarAoApp();
    await cair();
    await conectar();
    await subir();
    expect(naTela()).toEqual([...inicio, ...entre(81, 100), ...entre(131, 150)]);
    expect(pedidos).toEqual([
      { params: {}, silencioso: false },
      { params: {}, silencioso: false },
      { params: { before: 1 }, silencioso: false },
    ]);
    const argumentos = (apiService.get as jest.Mock).mock.calls.filter(([url]) =>
      url.endsWith('/messages'),
    );
    expect(argumentos.map(([, config]) => config)).toEqual([
      { params: {} },
      { params: {} },
      { params: { before: 1 } },
    ]);
  });
});
