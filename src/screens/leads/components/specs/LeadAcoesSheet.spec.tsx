import { NavigationContainerRefContext } from '@react-navigation/native';
import { configureStore } from '@reduxjs/toolkit';
import React from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { apiService } from '@/services/APIService';
import conversationReducer from '@/store/conversation/conversationSlice';
import { fetchLeads } from '@/store/lead/leadActions';
import { leadReload } from '@/store/lead/leadReload';
import leadReducer from '@/store/lead/leadSlice';
import type { Lead } from '@/store/lead/leadTypes';
import { showToast } from '@/utils/toastUtils';

import { LeadAcoesProvider, useLeadAcoes, type LeadAcoesApi } from '../LeadAcoesSheet';

jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 34 }) }));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('@/components-next/common/sheet/Sheet', () => ({ Sheet: 'Sheet' }));
let mockStore: ReturnType<typeof criarStore>;
jest.mock('react-redux', () => ({ useStore: () => mockStore }));
jest.mock('@/hooks', () => {
  const { useSyncExternalStore } = jest.requireActual<typeof React>('react');
  return {
    useAppDispatch: () => mockStore.dispatch,
    useAppSelector: (selector: (state: unknown) => unknown) =>
      useSyncExternalStore(mockStore.subscribe, () => selector(mockStore.getState())),
  };
});

type Pessoa = { id: number; account_id: number };
const criarStore = () =>
  configureStore({
    reducer: {
      auth: (
        state: { user: Pessoa } = { user: { id: 7, account_id: 1 } },
        action: { type: string; user?: Pessoa },
      ) => (action.type === 'test/user' ? { user: action.user! } : state),
      settings: (state = { installationUrl: 'https://atendimento.arqos.online/' }) => state,
      conversations: conversationReducer,
      leads: leadReducer,
    },
  });

const lead = (extra: Partial<Lead> = {}) =>
  ({ display_id: 20, coluna: 'atendimento', parado_em: null, lembrete: null, ...extra }) as Lead;
const ADIADO = lead({ coluna: 'parados', parado_em: 'adiados' });
const naLista = (...leads: Lead[]) =>
  void mockStore.dispatch({ type: fetchLeads.fulfilled.type, payload: { leads, vendidos: [] } });

let tree: ReactTestRenderer;
const present = jest.fn();
const dismiss = jest.fn();
const fluxo = jest.fn();
const lembrar = jest.fn();
let api: LeadAcoesApi;
const Probe = () => {
  api = useLeadAcoes();
  return null;
};
/** What is on the screen, from the bottom up. */
let rotas: object[];
const navegacao = { getRootState: () => ({ routes: rotas }) };
const abrir = (displayId = 20) => act(async () => api.open(displayId, { open: fluxo }));
const montar = async (oLead = lead()) => {
  await act(async () => naLista(oLead));
  await act(async () => {
    tree = create(
      <NavigationContainerRefContext.Provider value={navegacao as never}>
        <LeadAcoesProvider abrirLembrete={lembrar}>
          <Probe />
        </LeadAcoesProvider>
      </NavigationContainerRefContext.Provider>,
      {
        createNodeMock: ({ type }) =>
          (type as unknown) === 'Sheet' ? { present, dismiss, resize: jest.fn() } : null,
      },
    );
  });
  await abrir();
};
const folha = () => tree.root.findByType('Sheet' as never).props;
const linhas = () =>
  tree.root.findAll(
    ({ type, props }) =>
      typeof type !== 'string' && !!props.onPress && props.accessibilityRole === 'button',
  );
const rotulo = (no: ReturnType<typeof linhas>[number]) => no.findByType(Text).props.children;
const linha = (texto: string) => linhas().find(no => rotulo(no) === texto)!;
const tocar = (texto: string) => act(async () => linha(texto).props.onPress());
const subiu = () => act(async () => folha().onPresent());
const fechou = () => act(async () => folha().onDismiss());
const sair = () => act(async () => api.close());
const avisos = () => (showToast as jest.Mock).mock.calls.map(([{ message }]) => message);
const adiado = () => {
  let resolver!: (valor?: unknown) => void;
  const promessa = new Promise(aceitar => {
    resolver = aceitar;
  });
  return { promessa, resolver };
};

const TELA = { width: 390, height: 844, scale: 3, fontScale: 1 };
let recarregar: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  (useWindowDimensions as jest.Mock).mockReturnValue(TELA);
  mockStore = criarStore();
  rotas = [{ name: 'Tab' }, { name: 'ChatScreen', params: { conversationId: 20 } }];
  (apiService.post as jest.Mock).mockResolvedValue({
    data: { payload: { conversation_id: 20, current_status: 'open', snoozed_until: null } },
  });
  recarregar = jest.spyOn(leadReload, 'reloadUntil').mockResolvedValue();
});
afterEach(() => act(() => tree.unmount()));

it('mostra as ações do lead, e a última se distingue', async () => {
  await montar();
  expect(linhas().map(rotulo)).toEqual([
    'Agendar visita',
    'Lembrar depois',
    'Manter lead',
    'Aguardar lançamento',
    'Passar à IA',
    'Descartar',
  ]);
  const cor = (texto: string) =>
    StyleSheet.flatten(linha(texto).findByType(Text).props.style).color;
  expect(cor('Descartar')).not.toBe(cor('Agendar visita'));
  for (const no of linhas()) {
    expect(StyleSheet.flatten(no.props.style).minHeight).toBeGreaterThanOrEqual(44);
  }
});

describe('só age depois de fechada', () => {
  it.each([
    ['Voltar ao atendimento', 'encerrar', { visita_vencida: true }],
    ['Agendar visita', 'agendar', {}],
    ['Retomar', 'retomar', { parado_em: 'aguardando_lancamento' }],
    ['Manter lead', 'adiar', {}],
    ['Aguardar lançamento', 'aguardar', {}],
    ['Passar à IA', 'ia', {}],
    ['Descartar', 'discard', {}],
  ])('%s abre o fluxo %s', async (texto, qual, extra) => {
    await montar(lead(extra));
    await tocar(texto);
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(fluxo).not.toHaveBeenCalled();

    await fechou();
    expect(fluxo.mock.calls).toEqual([[qual, { conversationId: 20 }]]);
    expect(lembrar).not.toHaveBeenCalled();
  });

  it.each([
    ['Lembrar depois', null],
    ['Mudar lembrete', { quando: '2026-12-31T12:00:00Z', nota: null, prazo: null }],
  ])('%s abre a folha do lembrete', async (texto, lembrete) => {
    await montar(lead({ lembrete }));
    await tocar(texto);
    expect(lembrar).not.toHaveBeenCalled();
    await fechou();
    expect(lembrar.mock.calls).toEqual([[20]]);
    expect(fluxo).not.toHaveBeenCalled();
  });

  it('a mesma ação tocada duas vezes abre uma vez', async () => {
    await montar();
    await tocar('Passar à IA');
    await tocar('Passar à IA');
    await fechou();
    await fechou();
    expect(fluxo).toHaveBeenCalledTimes(1);
  });

  it('fechada sem escolha, não faz nada', async () => {
    await montar();
    await fechou();
    expect(fluxo).not.toHaveBeenCalled();
  });

  // While the sheet rises, iOS ignores the request to close it.
  it('tocada enquanto sobe, fecha quando termina de subir', async () => {
    await montar();
    await tocar('Agendar visita');
    await subiu();
    expect(dismiss).toHaveBeenCalledTimes(2);
    await fechou();
    expect(fluxo).toHaveBeenCalledTimes(1);

    await abrir();
    await subiu();
    expect(dismiss).toHaveBeenCalledTimes(2);
  });

  it('a escolha que ficou sem fechar não vale na abertura seguinte', async () => {
    await montar();
    await tocar('Descartar');
    await abrir();
    await fechou();
    expect(fluxo).not.toHaveBeenCalled();
  });
});

it('só existe depois de aberta pela primeira vez', async () => {
  await act(async () => {
    tree = create(
      <LeadAcoesProvider abrirLembrete={lembrar}>
        <Probe />
      </LeadAcoesProvider>,
    );
  });
  expect(tree.toJSON()).toBeNull();
  await sair();
  expect(dismiss).not.toHaveBeenCalled();
});

it('segue o lead da lista enquanto está aberta', async () => {
  await montar();
  await act(async () => naLista(ADIADO));
  expect(linhas().map(rotulo)).toContain('Reabrir');
});

it('as linhas ficam se o lead sai da lista, mas não servem a outro', async () => {
  await montar();
  await act(async () => naLista());
  expect(linhas()).not.toHaveLength(0);
  await abrir(21);
  expect(linhas()).toHaveLength(0);
});

// The screen of the lead is gone, or a push shows another one in its place.
describe('quando a tela do lead sai', () => {
  it('fecha, e o que se tocou não acontece', async () => {
    await montar();
    await subiu();
    await tocar('Descartar');
    dismiss.mockClear();
    await sair();
    expect(dismiss).toHaveBeenCalledTimes(1);
    await tocar('Passar à IA');
    await fechou();
    expect(fluxo).not.toHaveBeenCalled();
  });

  it('enquanto ainda sobe, fecha quando termina de subir', async () => {
    await montar();
    await sair();
    dismiss.mockClear();
    await subiu();
    expect(dismiss).toHaveBeenCalledTimes(1);
  });

  it('aberta para o lead seguinte antes de descer, vale para ele', async () => {
    await montar();
    await sair();
    await act(async () => naLista(lead({ display_id: 21 })));
    await abrir(21);
    dismiss.mockClear();
    await subiu();
    expect(dismiss).not.toHaveBeenCalled();
    await tocar('Agendar visita');
    await fechou();
    expect(fluxo.mock.calls).toEqual([['agendar', { conversationId: 21 }]]);
  });

  it('já fechada, não pede para fechar de novo', async () => {
    await montar();
    await fechou();
    await sair();
    expect(dismiss).not.toHaveBeenCalled();
  });
});

describe('altura', () => {
  it('abraça o conteúdo quando cabe', async () => {
    await montar();
    expect(folha()).toMatchObject({ autoSize: true });
    expect(tree.root.findAllByType(ScrollView)).toHaveLength(0);
  });

  it('com letra grande, ou tela baixa, rola', async () => {
    for (const tela of [
      { ...TELA, fontScale: 2.5 },
      { ...TELA, height: 390 },
    ]) {
      (useWindowDimensions as jest.Mock).mockReturnValue(tela);
      await montar();
      expect(folha()).toMatchObject({ scrollable: true });
      expect(folha().autoSize).toBeFalsy();
      expect(tree.root.findAllByType(ScrollView)).toHaveLength(1);
    }
  });
});

describe('reabrir', () => {
  const reabrir = async () => {
    await abrir();
    await tocar('Reabrir');
    await fechou();
  };
  const pedidos = () => (apiService.post as jest.Mock).mock.calls;

  it('abre a conversa e avisa o que a lista diz', async () => {
    recarregar.mockImplementation(async (refletiu: () => boolean) => {
      expect(refletiu()).toBe(false);
      naLista(lead());
      expect(refletiu()).toBe(true);
    });
    await montar(ADIADO);
    await reabrir();

    expect(pedidos()).toEqual([
      ['conversations/20/toggle_status', { status: 'open', snoozed_until: null }],
    ]);
    expect(avisos()).toEqual(['Atendimento reaberto']);
    expect(fluxo).not.toHaveBeenCalled();
  });

  it.each([
    ['aceita', () => {}],
    ['recusada', () => (apiService.post as jest.Mock).mockRejectedValue(new Error('offline'))],
  ])('%s, mas ainda adiado na lista: não confirma', async (_, preparar) => {
    preparar();
    // By the state: the deadline alone may move it out of "Parados".
    await montar(lead({ coluna: 'precisam', parado_em: 'adiados' }));
    await reabrir();
    expect(avisos()).toEqual(['Não foi possível confirmar a reabertura. Tente de novo.']);
  });

  it('um segundo toque enquanto reabre não faz nada, e depois volta a valer', async () => {
    const lista = adiado();
    recarregar.mockReturnValue(lista.promessa);
    await montar(ADIADO);
    await reabrir();
    expect(linha('Reabrir').props.disabled).toBe(true);
    expect(linha('Reabrir').props.accessibilityState).toMatchObject({ disabled: true });
    await reabrir();
    expect(pedidos()).toHaveLength(1);

    await act(async () => lista.resolver());
    expect(avisos()).toHaveLength(1);
    expect(linha('Reabrir').props.disabled).toBe(false);
    await reabrir();
    expect(pedidos()).toHaveLength(2);
  });

  it('enquanto um reabre, outro lead também pode ser reaberto', async () => {
    recarregar.mockReturnValue(new Promise(() => {}));
    await montar(ADIADO);
    await reabrir();
    await act(async () => naLista(ADIADO, { ...ADIADO, display_id: 21 }));
    await abrir(21);
    await tocar('Reabrir');
    await fechou();
    expect(pedidos().map(([url]) => url)).toEqual([
      'conversations/20/toggle_status',
      'conversations/21/toggle_status',
    ]);
  });

  it('as outras ações seguem valendo enquanto reabre', async () => {
    recarregar.mockReturnValue(new Promise(() => {}));
    await montar(ADIADO);
    await reabrir();
    await abrir();
    await tocar('Agendar visita');
    await fechou();
    expect(fluxo).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['com outro lead na tela, não diz nada', { conversationId: 21 }, 0],
    ['com a ficha do contato por cima da conversa do lead, avisa', { conversationId: '20' }, 1],
    ['de volta à lista, avisa', null, 1],
  ])('%s', async (_, params, total) => {
    await montar(ADIADO);
    recarregar.mockImplementation(async () => {
      rotas = [{ name: 'Tab' }];
      if (params) rotas.push({ name: 'ChatScreen', params }, { name: 'ContactDetails' });
      naLista(lead());
    });
    await reabrir();
    expect(avisos()).toHaveLength(total);
  });

  it('se o lead saiu da lista, não diz que reabriu', async () => {
    recarregar.mockImplementation(async () => naLista());
    await montar(ADIADO);
    await reabrir();
    expect(avisos()).toEqual([]);
  });

  it('se a conta mudou, a resposta não diz nada nem recarrega a lista da outra', async () => {
    const resposta = adiado();
    (apiService.post as jest.Mock).mockReturnValue(resposta.promessa);
    await montar(ADIADO);
    await reabrir();
    await act(async () => {
      mockStore.dispatch({ type: 'test/user', user: { id: 7, account_id: 2 } });
    });
    await act(async () => resposta.resolver({ data: { payload: {} } }));
    expect(recarregar).not.toHaveBeenCalled();
    expect(avisos()).toEqual([]);
  });
});
