import { configureStore } from '@reduxjs/toolkit';
import {
  createNavigationContainerRef,
  NavigationContainer,
  useRoute,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';
import { ActivityIndicator, AppState, Keyboard, Text, TextInput, View } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { LeadsStack } from '@/navigation/stack/LeadsStack';
import { setAccount } from '@/store/auth/authSlice';
import { fetchLeads } from '@/store/lead/leadActions';
import { leadReload } from '@/store/lead/leadReload';
import leadReducer from '@/store/lead/leadSlice';
import type { Lead, Vendido } from '@/store/lead/leadTypes';

import { cartaoDoLead } from '../viewModel/leadTexto';

// Real store, navigation and texts; the reminder sheet and the reloads have their own specs. Jest
// does not transform FlashList: React Native's list takes its place, drawing every row.
jest.mock('@shopify/flash-list', () => {
  const { FlatList } = jest.requireActual('react-native');
  return { FlashList: (props: object) => <FlatList {...props} initialNumToRender={50} /> };
});
// Only for the icons that the barrel brings along.
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View', createAnimatedComponent: (componente: unknown) => componente },
}));
jest.mock('@/utils', () => ({ useTabBarHeight: () => 83 }));
const mockAbrirLembrete = jest.fn();
jest.mock('../components/LembreteHost', () => ({
  useLembrete: () => ({ open: mockAbrirLembrete }),
}));

let mockStore: ReturnType<typeof criarStore>;
jest.mock('@/hooks', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useSyncExternalStore } = require('react');
  return {
    useAppSelector: (selector: (state: unknown) => unknown) =>
      useSyncExternalStore(mockStore.subscribe, () => selector(mockStore.getState())),
  };
});

const criarStore = () =>
  configureStore({
    reducer: {
      auth: (state: { user: object } = { user: { id: 7, account_id: 1 } }, action) => {
        if (setAccount.match(action) || action.type === 'test/conta') {
          return { user: { id: 7, account_id: action.payload } };
        }
        return state;
      },
      leads: leadReducer,
    },
  });

// Terça, 29/12/2026, 10h em São Paulo.
const AGORA = Date.parse('2026-12-29T13:00:00Z');
const haMinutos = (minutos: number) => new Date(AGORA - minutos * 60_000).toISOString();

const lead = (display_id: number, coluna: string, extra: Partial<Lead> = {}) =>
  ({
    id: display_id,
    display_id,
    coluna,
    subgrupo: null,
    motivo: null,
    etapa: 'atendimento',
    negociacao: null,
    nome: `Lead ${display_id}`,
    empreendimento: null,
    espera_desde: null,
    espera_resposta: false,
    visita: null,
    retomar: null,
    ultima_fala: null,
    com_ia_desde: null,
    pedido_pendente: null,
    lembrete: null,
    adiado_ate: null,
    ...extra,
  }) as Lead;

const RAFAEL = lead(1, 'precisam', {
  nome: 'Rafael Nunes',
  empreendimento: 'Residencial Norte',
  motivo: 'responder',
  espera_desde: haMinutos(40),
  espera_resposta: true,
  ultima_fala: { texto: 'Consigo visitar no sábado?', de: 'lead', em: haMinutos(40) },
});
const LUCIA = lead(2, 'atendimento', {
  nome: 'Lúcia Meireles',
  empreendimento: ['Aurora', 'Vila'],
});
const OTAVIO = lead(3, 'com_ia', { nome: 'Otávio Prado', com_ia_desde: haMinutos(2 * 1440) });
const TEREZA = lead(4, 'parados', { nome: 'Tereza Couto', subgrupo: 'aguardando_lancamento' });
const CARTEIRA = [RAFAEL, LUCIA, OTAVIO, TEREZA];
const HELENA: Vendido = {
  display_id: 90,
  nome: 'Helena Brito',
  empreendimento: '["Jardim Aurora","Vila do Parque"]',
  vendido_em: '2026-12-18T12:00:00Z',
};

const ERRO = 'Não foi possível atualizar seus leads.';
const VAZIO = 'Nenhum lead com você agora';
const LEMBRAR = 'Lembrar depois';

const pedir = (accountId = 1) =>
  mockStore.dispatch({ type: fetchLeads.pending.type, meta: { accountId } });
const chegar = (leads: Lead[], vendidos: Vendido[] = []) =>
  mockStore.dispatch({
    type: fetchLeads.fulfilled.type,
    payload: { leads, vendidos, geradoEm: new Date(AGORA).toISOString() },
  });
const falhar = () => mockStore.dispatch({ type: fetchLeads.rejected.type, error: {} });

let tree: ReactTestRenderer;
let reloadNow: jest.SpyInstance;
const navegacao = createNavigationContainerRef<{ Tab: undefined; ChatScreen: object }>();
const Raiz = createNativeStackNavigator();
const Conversa = () => <Text>{`conversa ${JSON.stringify(useRoute().params)}`}</Text>;

const montar = async (preparar: () => void) => {
  mockStore = criarStore();
  preparar();
  await act(async () => {
    tree = create(
      <NavigationContainer ref={navegacao}>
        <Raiz.Navigator>
          <Raiz.Screen name="Tab" component={LeadsStack} />
          <Raiz.Screen name="ChatScreen" component={Conversa} />
        </Raiz.Navigator>
      </NavigationContainer>,
    );
  });
  await act(async () => void (await jest.advanceTimersByTimeAsync(100)));
};
const montarCom = (leads: Lead[], vendidos: Vendido[] = []) =>
  montar(() => {
    pedir();
    chegar(leads, vendidos);
  });

const textosDe = (no: ReactTestInstance): string[] =>
  no.findAllByType(Text).map(({ props }) => [props.children].flat().join(''));
const textos = () => textosDe(tree.root);
const tudo = () => textos().join(' | ');
/** What can be tapped, by its label or, without one, by its text. */
const tocaveis = () =>
  tree.root
    .findAll(({ type, props }) => typeof type !== 'string' && props.accessibilityRole === 'button')
    .filter(({ props }) => props.onPress);
const rotuloDe = (no: ReactTestInstance) => no.props.accessibilityLabel ?? textosDe(no).join(' ');
const tocavel = (rotulo: string) => tocaveis().find(no => rotuloDe(no) === rotulo)!;
const tocar = (rotulo: string) => act(async () => void tocavel(rotulo).props.onPress());
const cartoes = () =>
  tocaveis()
    .map(rotuloDe)
    .filter(rotulo => CARTEIRA.some(({ nome }) => rotulo.startsWith(nome!)));
const campo = () => tree.root.findAllByType(TextInput)[0]?.props;
const buscar = (texto: string) => act(async () => campo().onChangeText(texto));
const filtros = () =>
  tocaveis()
    .filter(({ props }) => props.accessibilityState?.selected !== undefined)
    .map(no => [textosDe(no).join(' '), no.props.accessibilityState.selected]);
const atualizacao = () =>
  tree.root.findAll(({ props }) => !!props.refreshControl)[0].props.refreshControl.props;
const passar = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const estilosDe = (no: ReactTestInstance) => {
  const estilos = no.findAllByType(View).map(({ props }) => props.style);
  return [no.props.style, ...estilos].flat(Infinity).filter(Boolean);
};

beforeEach(() => {
  jest.useFakeTimers({ now: AGORA });
  jest.clearAllMocks();
  AppState.currentState = 'active';
  reloadNow = jest.spyOn(leadReload, 'reloadNow').mockResolvedValue();
});
afterEach(() => {
  act(() => tree.unmount());
  jest.useRealTimers();
});

describe('estados', () => {
  it('antes da primeira lista, mostra que está carregando', async () => {
    await montar(() => pedir());

    const roda = tree.root.findByType(ActivityIndicator);
    expect(roda.props.accessibilityLabel).toBe('Carregando seus leads');
    expect(textos()).toEqual(['Meus leads']);
    expect(campo()).toBeUndefined();
  });

  it('a lista de outra conta conta como não carregada', async () => {
    await montarCom(CARTEIRA, [HELENA]);
    await act(async () => void mockStore.dispatch({ type: 'test/conta', payload: 2 }));

    expect(textos()).toEqual(['Meus leads']);
    expect(tree.root.findAllByType(ActivityIndicator)).toHaveLength(1);
  });

  it('sem lead nenhum avisa, sem busca nem filtros', async () => {
    await montarCom([]);

    expect(textos()).toEqual(['Meus leads', VAZIO]);
    expect(campo()).toBeUndefined();
    expect(filtros()).toEqual([]);
  });

  it('avisa quando a busca não acha ninguém', async () => {
    await montarCom(CARTEIRA);
    await buscar(' xyz ');

    expect(textos()).toContain('Nenhum lead encontrado para "xyz"');
    expect(textos()).not.toContain(VAZIO);
    expect(cartoes()).toEqual([]);

    await tocar('Limpar a busca');
    expect(campo().value).toBe('');
    expect(cartoes()).toHaveLength(3);
  });

  it('o erro fica em cima da lista anterior e oferece tentar de novo', async () => {
    await montarCom(CARTEIRA);
    await act(async () => void falhar());

    expect(textos()).toContain(ERRO);
    expect(cartoes()).toHaveLength(3);

    await tocar('Tentar de novo');
    expect(reloadNow).toHaveBeenCalledTimes(1);

    await act(async () => void chegar(CARTEIRA));
    expect(textos()).not.toContain(ERRO);
  });

  it('durante uma nova tentativa, outro toque não pede de novo', async () => {
    let terminar!: () => void;
    reloadNow.mockReturnValue(new Promise<void>(resolve => (terminar = resolve)));
    await montarCom(CARTEIRA);
    await act(async () => void falhar());
    await tocar('Tentar de novo');

    expect(tree.root.findAll(no => no.props.disabled === true && !!no.props.onPress)).not.toEqual(
      [],
    );
    await act(async () => terminar());
    expect(tree.root.findAll(no => no.props.disabled === true && !!no.props.onPress)).toEqual([]);
  });

  it('erro na primeira carga não diz que não há leads', async () => {
    await montar(() => {
      pedir();
      falhar();
    });

    expect(textos()).toContain(ERRO);
    expect(textos()).not.toContain(VAZIO);
    expect(tree.root.findAllByType(ActivityIndicator)).toEqual([]);
  });

  it('erro na recarga da carteira vazia mantém o aviso de vazio', async () => {
    await montarCom([]);
    await act(async () => void falhar());

    expect(textos()).toEqual(expect.arrayContaining([ERRO, VAZIO]));
  });

  it('puxar para baixo recarrega, até terminar', async () => {
    let terminar!: () => void;
    reloadNow.mockReturnValue(new Promise<void>(resolve => (terminar = resolve)));
    await montarCom(CARTEIRA);
    expect(atualizacao().refreshing).toBe(false);

    await act(async () => void atualizacao().onRefresh());
    expect(reloadNow).toHaveBeenCalledTimes(1);
    expect(atualizacao().refreshing).toBe(true);

    await act(async () => terminar());
    expect(atualizacao().refreshing).toBe(false);
  });
});

describe('cartão', () => {
  it('mostra nome, fala, empreendimento, estado e o que fazer', async () => {
    await montarCom(CARTEIRA);

    expect(textosDe(tocavel('Rafael Nunes, Espera há 40 min, Responder'))).toEqual([
      'Rafael Nunes',
      'Consigo visitar no sábado?',
      'Residencial Norte',
      'Espera há 40 min',
      'Responder',
    ]);
    expect(textos()).toContain('Aurora, Vila');
  });

  it('é um elemento só, com o rótulo do lead', async () => {
    await montarCom([RAFAEL, LUCIA]);

    expect(cartoes()).toEqual([RAFAEL, LUCIA].map(l => cartaoDoLead(l, AGORA).rotulo));
  });

  it('prazo, avisos, anotação, datas e pedido aparecem por escrito, nesta ordem', async () => {
    const cheio = lead(9, 'precisam', {
      nome: 'Rafael Dias',
      motivo: 'lembrete',
      espera_desde: haMinutos(120),
      espera_resposta: true,
      visita: { quando: '2026-12-27T13:00:00Z', status: null, pre_reserva: false },
      visita_vencida: true,
      retomar: { desde: null, devolve_em: '2026-12-29T13:40:00Z', destino: 'ia' },
      lembrete: {
        quando: haMinutos(10),
        nota: 'mandar a tabela',
        prazo: { tipo: 'prazo', em: '2026-12-31T17:00:00Z' },
      },
      pedido_pendente: 'descarte',
    });
    await montarCom([cheio]);

    const { rotulo } = cartaoDoLead(cheio, AGORA);
    expect(textosDe(tocavel(rotulo)).slice(1)).toEqual([
      'Volta para a IA em 40 min',
      'Espera há 2 h',
      'Visita vencida',
      'Lembrete',
      'mandar a tabela',
      'Falar até quinta, 14h',
      'Aguardando a supervisão',
    ]);
  });

  it('sem estado nem fala, não desenha etiqueta vazia nem escreve "null"', async () => {
    await montarCom([
      lead(5, 'atendimento', { etapa: 'nova_etapa', nome: 'Rafael', ultima_fala: null }),
    ]);

    expect(textosDe(tocavel('Rafael'))).toEqual(['Rafael']);
  });

  it('o nome nunca é cortado', async () => {
    await montarCom([RAFAEL]);

    const nome = tree.root
      .findAllByType(Text)
      .find(({ props }) => props.children === 'Rafael Nunes')!;
    expect(nome.props.numberOfLines).toBeUndefined();
  });

  it('o toque empilha a conversa do lead, também com a IA', async () => {
    await montarCom(CARTEIRA);
    await tocar('Otávio Prado, Com a IA há 2 dias');

    expect(navegacao.getRootState().routes.map(({ name, params }) => [name, params])).toEqual([
      ['Tab', undefined],
      ['ChatScreen', { conversationId: 3 }],
    ]);
  });

  it('o despertador abre o lembrete, e não o lead, e não existe em Com a IA', async () => {
    const fecharTeclado = jest.spyOn(Keyboard, 'dismiss');
    await montarCom([RAFAEL, OTAVIO]);
    const despertadores = tocaveis().filter(no => rotuloDe(no) === LEMBRAR);

    expect(despertadores).toHaveLength(1);
    // Inside the card, the screen reader would not reach it.
    expect(tocavel(cartoes()[0]).findAll(no => no.props.accessibilityLabel === LEMBRAR)).toEqual(
      [],
    );

    await tocar(LEMBRAR);
    expect(mockAbrirLembrete.mock.calls).toEqual([[1]]);
    expect(fecharTeclado).toHaveBeenCalled();
    expect(navegacao.getRootState().routes).toHaveLength(1);
  });
});

describe('grupos, filtros e busca', () => {
  it('há um filtro por grupo com lead, e cada um diz se está escolhido', async () => {
    await montarCom(CARTEIRA);
    expect(filtros()).toEqual([
      ['Todos 4', true],
      ['Precisam de você 1', false],
      ['Em atendimento 1', false],
      ['Com a IA 1', false],
      ['Parados 1', false],
    ]);

    await tocar('Em atendimento 1');
    expect(filtros().filter(([, escolhido]) => escolhido)).toEqual([['Em atendimento 1', true]]);
    expect(cartoes()).toEqual(['Lúcia Meireles, Em atendimento']);
  });

  it('Parados começa recolhido e abre com os subgrupos', async () => {
    const cabecalho = () =>
      tocaveis().find(({ props }) => props.accessibilityState?.expanded !== undefined)!;
    const setaVirada = () => estilosDe(cabecalho()).some(({ transform }) => !!transform);
    await montarCom(CARTEIRA);
    expect(cabecalho().props.accessibilityState.expanded).toBe(false);
    expect(setaVirada()).toBe(false);
    expect(tudo()).not.toContain('Tereza');

    await act(async () => void cabecalho().props.onPress());
    expect(cabecalho().props.accessibilityState.expanded).toBe(true);
    expect(setaVirada()).toBe(true);
    expect(textos()).toEqual(expect.arrayContaining(['Aguardando lançamento · 1', 'Tereza Couto']));

    await act(async () => void cabecalho().props.onPress());
    expect(tudo()).not.toContain('Tereza');
  });

  it('a busca acha em Parados, sem acento, e soma com o filtro', async () => {
    await montarCom(CARTEIRA);
    await buscar('tereza');
    expect(cartoes()).toEqual(['Tereza Couto, Aguardando lançamento']);

    await buscar('LUCIA');
    expect(cartoes()).toEqual(['Lúcia Meireles, Em atendimento']);

    await buscar('e');
    expect(cartoes()).toHaveLength(3);
    await tocar('Em atendimento 1');
    expect(cartoes()).toEqual(['Lúcia Meireles, Em atendimento']);
  });

  it('o filtro que esvazia volta para Todos, e fica lá', async () => {
    await montarCom(CARTEIRA);
    await tocar('Em atendimento 1');
    await act(async () => void chegar([RAFAEL]));
    expect(filtros()[0]).toEqual(['Todos 1', true]);

    await act(async () => void chegar(CARTEIRA));
    expect(filtros()[0]).toEqual(['Todos 4', true]);
  });

  it('a troca de conta leva embora o filtro e a busca', async () => {
    await montarCom(CARTEIRA);
    await tocar('Em atendimento 1');
    await buscar('lucia');
    await act(async () => {
      mockStore.dispatch(setAccount(2));
      pedir(2);
      chegar(CARTEIRA);
    });

    expect(campo().value).toBe('');
    expect(filtros()[0]).toEqual(['Todos 4', true]);
  });
});

describe('vendidos', () => {
  it('vêm no fim, com nome, empreendimento e data, só para consulta', async () => {
    await montarCom(CARTEIRA, [HELENA]);

    expect(textos().slice(-4)).toEqual([
      'Vendidos',
      'Helena Brito',
      'Jardim Aurora, Vila do Parque',
      '18/12',
    ]);
    expect(
      tree.root.findAll(no => !!no.props.onPress && textosDe(no).includes('Helena Brito')),
    ).toEqual([]);
    expect(filtros()[0]).toEqual(['Todos 4', true]);
  });

  it('aparecem também sem nenhum lead', async () => {
    await montarCom([], [HELENA]);

    expect(textos()).toEqual(expect.arrayContaining([VAZIO, 'Helena Brito']));
  });

  it('somem ao filtrar e ao buscar', async () => {
    await montarCom(CARTEIRA, [HELENA]);
    await tocar('Em atendimento 1');
    expect(tudo()).not.toContain('Vendidos');

    await tocar('Todos 4');
    expect(tudo()).toContain('Vendidos');
    await buscar('helena');
    expect(tudo()).not.toContain('Vendidos');
  });
});

describe('relógio', () => {
  const espera = () => textos().find(texto => texto.startsWith('Espera há'));
  const trocarEstado = (estado: 'active' | 'background') => {
    AppState.currentState = estado;
    const ouvintes = (AppState.addEventListener as jest.Mock).mock.calls
      .filter(([evento]) => evento === 'change')
      .map(([, ouvinte]) => ouvinte);
    return act(async () => ouvintes.forEach(ouvinte => ouvinte(estado)));
  };

  it('o tempo do cartão anda sozinho, sem pedir nada ao servidor', async () => {
    await montarCom([RAFAEL]);
    expect(espera()).toBe('Espera há 40 min');

    await passar(60_000);
    expect(espera()).toBe('Espera há 41 min');
    expect(reloadNow).not.toHaveBeenCalled();
  });

  it('para com outra tela por cima e acerta a hora na volta', async () => {
    await montarCom([RAFAEL]);
    await act(async () => void navegacao.navigate('ChatScreen', {}));
    await passar(5 * 60_000);
    expect(espera()).toBe('Espera há 40 min');

    await act(async () => void navegacao.goBack());
    expect(espera()).toBe('Espera há 45 min');
  });

  it('para com o app em segundo plano e acerta a hora na volta', async () => {
    await montarCom([RAFAEL]);
    await trocarEstado('background');
    await passar(5 * 60_000);
    expect(espera()).toBe('Espera há 40 min');

    await trocarEstado('active');
    expect(espera()).toBe('Espera há 45 min');
  });
});

it('os alvos de toque têm ao menos 44 de altura', async () => {
  const altura = (no: ReactTestInstance) =>
    Math.max(...estilosDe(no).map(({ minHeight = 0, height = 0 }) => Math.max(minHeight, height)));
  const baixos = () => tocaveis().filter(no => altura(no) < 44);
  await montarCom(CARTEIRA);
  await act(async () => void falhar());
  expect(tocaveis().map(rotuloDe)).toEqual(
    expect.arrayContaining(['Tentar de novo', 'Todos 4', 'Parados 1', LEMBRAR]),
  );
  expect(baixos().map(rotuloDe)).toEqual([]);

  await buscar('a');
  expect(tocavel('Limpar a busca')).toBeDefined();
  expect(baixos().map(rotuloDe)).toEqual([]);
});
