import { configureStore } from '@reduxjs/toolkit';
import React from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import type { SheetRef } from '@/components-next/common/sheet/Sheet';
import { apiService } from '@/services/APIService';
import conversationReducer from '@/store/conversation/conversationSlice';
import { fetchLeads } from '@/store/lead/leadActions';
import { leadReload } from '@/store/lead/leadReload';
import leadReducer from '@/store/lead/leadSlice';
import type { Lead } from '@/store/lead/leadTypes';
import { showToast } from '@/utils/toastUtils';

import { LeadAcoesSheet } from '../LeadAcoesSheet';

jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 34 }) }));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));
jest.mock('@/components-next/common/sheet/Sheet', () => ({ Sheet: 'Sheet' }));
const mockFluxo = jest.fn();
jest.mock('@/screens/chat-screen/components/attendance/AttendanceFlowHost', () => ({
  useAttendanceFlow: () => ({ open: mockFluxo }),
}));
const mockLembrete = jest.fn();
jest.mock('../LembreteHost', () => ({ useLembrete: () => ({ open: mockLembrete }) }));

let mockStore: ReturnType<typeof criarStore>;
jest.mock('react-redux', () => ({ useStore: () => mockStore }));
jest.mock('@/hooks', () => ({ useAppDispatch: () => mockStore.dispatch }));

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
const ref = React.createRef<SheetRef>();
const montar = (oLead = lead()) =>
  act(async () => {
    tree = create(<LeadAcoesSheet ref={ref} lead={oLead} />, {
      createNodeMock: ({ type }) =>
        (type as unknown) === 'Sheet' ? { present, dismiss, resize: jest.fn() } : null,
    });
  });
const folha = () => tree.root.findByType('Sheet' as never).props;
const linhas = () =>
  tree.root.findAll(
    ({ type, props }) =>
      typeof type !== 'string' && !!props.onPress && props.accessibilityRole === 'button',
  );
const rotulo = (no: ReturnType<typeof linhas>[number]) => no.findByType(Text).props.children;
const linha = (texto: string) => linhas().find(no => rotulo(no) === texto)!;
const tocar = (texto: string) => act(async () => linha(texto).props.onPress());
const fechou = () => act(async () => folha().onDismiss());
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
  ])('%s abre o fluxo %s', async (texto, fluxo, extra) => {
    await montar(lead(extra));
    await tocar(texto);
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(mockFluxo).not.toHaveBeenCalled();

    await fechou();
    expect(mockFluxo.mock.calls).toEqual([[fluxo, { conversationId: 20 }]]);
    expect(mockLembrete).not.toHaveBeenCalled();
  });

  it.each([
    ['Lembrar depois', null],
    ['Mudar lembrete', { quando: '2026-12-31T12:00:00Z', nota: null, prazo: null }],
  ])('%s abre a folha do lembrete', async (texto, lembrete) => {
    await montar(lead({ lembrete }));
    await tocar(texto);
    expect(mockLembrete).not.toHaveBeenCalled();
    await fechou();
    expect(mockLembrete.mock.calls).toEqual([[20]]);
    expect(mockFluxo).not.toHaveBeenCalled();
  });

  it('a mesma ação tocada duas vezes abre uma vez', async () => {
    await montar();
    await tocar('Passar à IA');
    await tocar('Passar à IA');
    await fechou();
    await fechou();
    expect(mockFluxo).toHaveBeenCalledTimes(1);
  });

  it('fechada sem escolha, não faz nada', async () => {
    await montar();
    await fechou();
    expect(mockFluxo).not.toHaveBeenCalled();
  });

  // While the sheet rises, iOS ignores the request to close it.
  it('tocada enquanto sobe, fecha quando termina de subir', async () => {
    await montar();
    await tocar('Agendar visita');
    await act(async () => folha().onPresent());
    expect(dismiss).toHaveBeenCalledTimes(2);
    await fechou();
    expect(mockFluxo).toHaveBeenCalledTimes(1);

    await act(async () => folha().onPresent());
    expect(dismiss).toHaveBeenCalledTimes(2);
  });

  it('a escolha que ficou sem fechar não vale na abertura seguinte', async () => {
    await montar();
    await tocar('Descartar');
    await act(async () => folha().onWillPresent());
    await fechou();
    expect(mockFluxo).not.toHaveBeenCalled();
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
    await tocar('Reabrir');
    await fechou();
  };
  const pedidos = () => (apiService.post as jest.Mock).mock.calls;

  it('abre a conversa e avisa o que a lista diz', async () => {
    naLista(ADIADO);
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
    expect(mockFluxo).not.toHaveBeenCalled();
  });

  it.each([
    ['aceita', () => {}],
    ['recusada', () => (apiService.post as jest.Mock).mockRejectedValue(new Error('offline'))],
  ])('%s, mas ainda adiado na lista: não confirma', async (_, preparar) => {
    preparar();
    // By the state: the deadline alone may move it out of "Parados".
    naLista(lead({ coluna: 'precisam', parado_em: 'adiados' }));
    await montar(ADIADO);
    await reabrir();
    expect(avisos()).toEqual(['Não foi possível confirmar a reabertura. Tente de novo.']);
  });

  it('um segundo toque enquanto reabre não faz nada, e depois volta a valer', async () => {
    naLista(ADIADO);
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

  it('as outras ações seguem valendo enquanto reabre', async () => {
    naLista(ADIADO);
    recarregar.mockReturnValue(new Promise(() => {}));
    await montar(ADIADO);
    await reabrir();
    await tocar('Agendar visita');
    await fechou();
    expect(mockFluxo).toHaveBeenCalledTimes(1);
  });

  it('se o lead saiu da lista, não diz que reabriu', async () => {
    naLista();
    await montar(ADIADO);
    await reabrir();
    expect(avisos()).toEqual([]);
  });

  it('se a conta mudou, a resposta não diz nada nem recarrega a lista da outra', async () => {
    naLista(ADIADO);
    const resposta = adiado();
    (apiService.post as jest.Mock).mockReturnValue(resposta.promessa);
    await montar(ADIADO);
    await reabrir();
    mockStore.dispatch({ type: 'test/user', user: { id: 7, account_id: 2 } });
    await act(async () => resposta.resolver({ data: { payload: {} } }));
    expect(recarregar).not.toHaveBeenCalled();
    expect(avisos()).toEqual([]);
  });
});
