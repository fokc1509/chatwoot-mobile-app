import { combineReducers, configureStore } from '@reduxjs/toolkit';
import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { apiService } from '@/services/APIService';
import { assignableAgentActions } from '@/store/assignable-agent/assignableAgentActions';
import assignableAgentReducer from '@/store/assignable-agent/assignableAgentSlice';
import contactReducer, { updateContact } from '@/store/contact/contactSlice';
import { customAttributeActions } from '@/store/custom-attribute/customAttributeActions';
import customAttributeReducer from '@/store/custom-attribute/customAttributeSlice';
import type { Lead } from '@/store/lead/leadTypes';
import type { Agent, Contact } from '@/types';
import { transformConversation, transformCustomAttribute } from '@/utils/camelCaseKeys';
import { openURL } from '@/utils/urlUtils';

import { Etiqueta } from '../Etiqueta';
import { LeadFicha } from '../LeadFicha';

// Real store, services and texts: only the server is fake.
jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn() } }));
jest.mock('@/utils/urlUtils', () => ({ openURL: jest.fn() }));

type Pessoa = { id: number; account_id: number; name: string };
const EU: Pessoa = { id: 7, account_id: 1, name: 'Rita' };
const reducer = combineReducers({
  auth: (state: { user: Pessoa } = { user: EU }, action: { type: string; user?: Pessoa }) =>
    action.type === 'test/user' ? { user: action.user! } : state,
  settings: (state = { installationUrl: 'https://atendimento.arqos.online/' }) => state,
  contacts: contactReducer,
  customAttributes: customAttributeReducer,
  assignableAgents: assignableAgentReducer,
});
const criarStore = () => configureStore({ reducer });
let mockStore: ReturnType<typeof criarStore>;
jest.mock('@/hooks', () => {
  const { useSyncExternalStore } = jest.requireActual<typeof React>('react');
  return {
    useAppDispatch: () => mockStore.dispatch,
    useAppSelector: (selector: (state: unknown) => unknown) =>
      useSyncExternalStore(mockStore.subscribe, () => selector(mockStore.getState())),
  };
});

// Sábado, 26/12/2026, 12h em São Paulo.
const AGORA = Date.parse('2026-12-26T15:00:00Z');
const ATE_SEGUNDA = { tipo: 'prazo', em: '2026-12-28T20:06:00Z' };
const FALE_ATE_SEGUNDA = 'Fale com o lead até segunda, 17h06';

const lead = (extra: Partial<Lead> = {}) =>
  ({
    display_id: 20,
    etapa: 'atendimento',
    visita: null,
    visita_sem_confirmacao: false,
    lembrete: null,
    pedido_pendente: null,
    atualizada_em: 10,
    ...extra,
  }) as Lead;
/** The same lead after something happened to it. */
let mudancas = 10;
const mexido = () => lead({ atualizada_em: (mudancas += 1) });
const conversa = (extra: object = {}, contato: object = {}) =>
  transformConversation({
    id: 20,
    inbox_id: 5,
    labels: [],
    custom_attributes: {},
    updated_at: 10,
    meta: { sender: { id: 1, name: 'Ana', custom_attributes: {}, ...contato } },
    ...extra,
  });
const definicao = (id: number, chave: string, nome: string, tipo = 'text') => ({
  id,
  attribute_key: chave,
  attribute_display_name: nome,
  attribute_display_type: tipo,
  attribute_model: 'contact_attribute',
});
const DEFINICOES = [
  definicao(1, 'renda_familiar', 'Renda familiar'),
  definicao(2, 'tem_pet', 'Tem pet', 'checkbox'),
  definicao(3, 'planta', 'Planta', 'link'),
  definicao(4, 'vazio', 'Campo vazio'),
  { ...definicao(5, 'campanha', 'Campanha'), attribute_model: 'conversation_attribute' },
];

const get = apiService.get as jest.Mock;
const LEMBRETE = 'conversations/20/lembrete';
const comPrazo = (prazo: unknown) =>
  get.mockImplementation(async (url: string) => ({
    data: url.endsWith('/lembrete') ? { prazo, lembrete: null } : DEFINICOES,
  }));
const consultas = () => get.mock.calls.map(([url]) => url).filter(url => url.endsWith('/lembrete'));

let tree: ReactTestRenderer;
type Props = React.ComponentProps<typeof LeadFicha>;
let props: Props;
const mostrar = (mudou: Partial<Props> = {}) =>
  act(async () => {
    props = { ...props, ...mudou };
    const ficha = <LeadFicha {...props} />;
    if (tree) tree.update(ficha);
    else tree = create(ficha);
  });
const textos = (raiz: ReactTestInstance = tree.root) =>
  raiz.findAllByType(Text).map(({ props: { children } }) => [children].flat().join(''));
const naFicha = (texto: string) => textos().some(este => este.includes(texto));
const entrar = (user: Pessoa) =>
  act(async () => void mockStore.dispatch({ type: 'test/user', user }));

beforeEach(() => {
  jest.useFakeTimers({ now: AGORA });
  jest.clearAllMocks();
  mockStore = criarStore();
  mockStore.dispatch(
    customAttributeActions.index.fulfilled(
      { payload: DEFINICOES.map(transformCustomAttribute) },
      '',
    ),
  );
  comPrazo(null);
  tree = undefined as never;
  props = { lead: lead(), conversa: conversa(), agora: AGORA, aberta: true };
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.useRealTimers();
});

describe('até quando falar com o lead', () => {
  it('só pergunta ao servidor com a Ficha aberta, e de novo quando o lead muda', async () => {
    comPrazo(ATE_SEGUNDA);
    await mostrar({ aberta: false });
    expect(consultas()).toEqual([]);

    await mostrar({ aberta: true });
    expect(get.mock.calls).toEqual([[LEMBRETE, expect.objectContaining({ accountId: 1 })]]);
    expect(textos()).toContain(FALE_ATE_SEGUNDA);

    await mostrar({ agora: AGORA + 60_000 });
    expect(consultas()).toHaveLength(1);
    await mostrar({ lead: mexido() });
    expect(consultas()).toHaveLength(2);

    await mostrar({ aberta: false });
    await mostrar({ lead: lead() });
    expect(consultas()).toHaveLength(2);
  });

  it('a lista que recarrega sem nada novo do lead não pergunta outra vez', async () => {
    comPrazo(ATE_SEGUNDA);
    await mostrar();
    await mostrar({ lead: lead() });
    await mostrar({ lead: lead({ nome: 'Outro nome' }) });
    expect(consultas()).toHaveLength(1);
    expect(textos()).toContain(FALE_ATE_SEGUNDA);
  });

  it.each<[string, Partial<Lead>]>([
    ['a conversa', { atualizada_em: 11.5 }],
    ['o lembrete', { lembrete: { quando: '2026-12-30T12:00:00Z', nota: null, prazo: null } }],
    ['a espera do cliente', { espera_desde: '2026-12-26T14:00:00Z' }],
    ['a última fala', { ultima_fala: { de: 'lead', texto: 'oi', em: '2026-12-26T14:00:00Z' } }],
    ['a cobrança', { retomar: { desde: null, devolve_em: '2026-12-27T14:00:00Z', destino: 'ia' } }],
    ['o adiamento', { adiado_ate: '2027-01-10T14:00:00Z' }],
    ['a visita', { visita: { quando: '2026-12-29T14:00:00Z', status: null, pre_reserva: false } }],
    ['o pedido à supervisão', { pedido_pendente: 'descarte' }],
  ])('pergunta outra vez quando muda %s', async (_, parte) => {
    comPrazo(ATE_SEGUNDA);
    await mostrar();
    await mostrar({ lead: lead(parte) });
    expect(consultas()).toHaveLength(2);
    await mostrar({ lead: lead(parte) });
    expect(consultas()).toHaveLength(2);
  });

  it('sem resposta, pergunta na recarga seguinte; recusado, não', async () => {
    get.mockRejectedValue(new Error('rede'));
    await mostrar();
    expect(consultas()).toHaveLength(1);
    get.mockRejectedValue(
      Object.assign(new Error('422'), { response: { status: 422, data: { code: 'X' } } }),
    );
    await mostrar({ lead: lead() });
    expect(consultas()).toHaveLength(2);
    await mostrar({ lead: lead() });
    expect(consultas()).toHaveLength(2);
  });

  it('vencido: a hora de agora, mandada pelo servidor, não vira prazo', async () => {
    // The page clock is up to a minute behind the answer.
    jest.setSystemTime(AGORA + 50_000);
    comPrazo({ tipo: 'prazo', em: new Date(AGORA + 70_000).toISOString() });
    await mostrar();
    expect(textos()).toContain('O prazo para falar com o lead venceu');
  });

  it('acompanha a recarga da lista e o relógio', async () => {
    comPrazo({ tipo: 'cobranca', em: '2026-12-26T19:00:00Z' });
    await mostrar();
    // What is urgent is a label, and not only a colour.
    const urgente = () => tree.root.findAllByType(Etiqueta).map(({ props: { texto } }) => texto);
    expect(urgente()).toEqual(['Cobrança aberta. Responda até hoje, 16h']);
    await mostrar({ agora: Date.parse('2026-12-26T19:01:00Z') });
    expect(urgente()).toEqual(['O prazo para falar com o lead venceu hoje, 16h']);

    comPrazo({ tipo: 'mantido', em: '2027-01-10T15:00:00Z' });
    await mostrar({ lead: mexido() });
    expect(urgente()).toEqual([]);
    expect(textos()).toContain(
      'Este lead está com você, sem cobrança, até 10/01, enquanto o cliente não escrever.',
    );

    comPrazo(null);
    await mostrar({ lead: mexido() });
    expect(textos()).toEqual([]);
  });

  it('a data fica enquanto a nova não chega, e some se o servidor recusa ou falha', async () => {
    comPrazo(ATE_SEGUNDA);
    await mostrar();
    let recusar!: (erro: Error) => void;
    get.mockReturnValue(new Promise((_, rejeitar) => (recusar = rejeitar)));
    await mostrar({ lead: mexido() });
    expect(textos()).toContain(FALE_ATE_SEGUNDA);
    await act(async () => recusar(new Error('rede')));
    expect(textos()).toEqual([]);
  });

  it.each(['descarte', 'adiamento'])('com pedido de %s na supervisão: nada', async pedido => {
    comPrazo(ATE_SEGUNDA);
    await mostrar({ lead: lead({ pedido_pendente: pedido }) });
    expect(textos()).toEqual([]);
  });

  describe('resposta atrasada', () => {
    let chegar!: () => Promise<void>;
    beforeEach(async () => {
      let resolver!: (valor: unknown) => void;
      get.mockReturnValue(new Promise(aceitar => (resolver = aceitar)));
      await mostrar();
      chegar = () =>
        act(async () =>
          resolver({ data: { prazo: { tipo: 'prazo', em: '2026-12-27T15:00:00Z' } } }),
        );
    });

    it('não toma o lugar da mais nova', async () => {
      comPrazo(ATE_SEGUNDA);
      await mostrar({ lead: mexido() });
      await chegar();
      expect(textos()).toEqual([FALE_ATE_SEGUNDA]);
    });

    it('do lead anterior é ignorada', async () => {
      get.mockReturnValue(new Promise(() => {}));
      await mostrar({ lead: lead({ display_id: 21 }) });
      await chegar();
      expect(textos()).toEqual([]);
    });

    it('da conta anterior é ignorada, mesmo que o número seja igual', async () => {
      get.mockReturnValue(new Promise(() => {}));
      await entrar({ ...EU, account_id: 2 });
      expect(get).toHaveBeenLastCalledWith(LEMBRETE, expect.objectContaining({ accountId: 2 }));
      await chegar();
      expect(textos()).toEqual([]);
    });
  });

  it('o prazo de um lead não aparece no seguinte, nem em outra conta', async () => {
    comPrazo(ATE_SEGUNDA);
    await mostrar();
    get.mockReturnValue(new Promise(() => {}));
    await mostrar({ lead: lead({ display_id: 21 }) });
    expect(textos()).toEqual([]);

    comPrazo(ATE_SEGUNDA);
    await mostrar({ lead: lead() });
    expect(textos()).toEqual([FALE_ATE_SEGUNDA]);
    get.mockReturnValue(new Promise(() => {}));
    await entrar({ ...EU, account_id: 2 });
    expect(textos()).toEqual([]);
  });
});

describe('visita', () => {
  const visita = { quando: '2099-12-27T13:00:00Z', status: 'agendada', pre_reserva: false };
  const por = (id: number) => conversa({ custom_attributes: { visita_agendada: { por: id } } });

  it('data, quem confirmou e a confirmação que não saiu', async () => {
    mockStore.dispatch(
      assignableAgentActions.fetchAgents.fulfilled(
        { inboxIds: [5], agents: [{ id: 8, name: 'Otávio' } as Agent] },
        '',
        { inboxIds: [5] } as never,
      ),
    );
    await mostrar({ lead: lead({ visita, visita_sem_confirmacao: true }), conversa: por(8) });
    expect(textos()).toEqual([
      'Visita',
      '27/12/2099, 10:00',
      'Confirmada por Otávio',
      'Confirmação não enviada ao lead',
    ]);
  });

  it('o próprio corretor tem nome antes de a lista de agentes chegar', async () => {
    await mostrar({ lead: lead({ visita }), conversa: por(7) });
    expect(textos()).toContain('Confirmada por Rita');
  });

  it('sem saber a situação, mostra só a data', async () => {
    await mostrar({ lead: lead({ visita }) });
    expect(textos()).toEqual(['Visita', '27/12/2099, 10:00']);
  });
});

it('lembrete com a anotação, e sem data legível nada', async () => {
  const lembrete = { quando: '2026-12-30T17:00:00Z', nota: 'Mandar as plantas', prazo: null };
  await mostrar({ lead: lead({ lembrete }) });
  expect(textos()).toEqual(['Lembrete', 'quarta, 30/12, às 14h', 'Mandar as plantas']);

  await mostrar({ lead: lead({ lembrete: { ...lembrete, quando: 'x' } }) });
  expect(textos()).toEqual([]);
});

it('etapas vividas', async () => {
  await mostrar({ conversa: conversa({ labels: ['stage:visitar', 'fup', 'stage:preco'] }) });
  expect(textos()).toEqual(['Etapas já vividas', 'Preço', 'Quer visitar']);
});

describe('contato', () => {
  const ANA = {
    phone_number: '+55 00 00000-0000',
    email: 'ana@exemplo.com',
    custom_attributes: { renda_familiar: 'até 10 mil', tem_pet: false, vazio: '', campanha: 'x' },
  };

  it('telefone, e-mail e os atributos preenchidos do contato', async () => {
    await mostrar({ conversa: conversa({}, ANA) });
    expect(textos()).toEqual([
      'Telefone',
      '+55 00 00000-0000',
      'E-mail',
      'ana@exemplo.com',
      'Renda familiar',
      'até 10 mil',
      'Tem pet',
      'Não',
    ]);
  });

  it('vale o que os avisos de contato já mudaram, e não a cópia da conversa', async () => {
    mockStore.dispatch(updateContact({ id: 1, email: 'novo@exemplo.com' } as Contact));
    await mostrar({ conversa: conversa({}, ANA) });
    expect(naFicha('novo@exemplo.com')).toBe(true);
    expect(naFicha('ana@exemplo.com')).toBe(false);
  });

  it('o atributo de link abre o endereço', async () => {
    const url = 'https://exemplo.com/planta';
    await mostrar({ conversa: conversa({}, { custom_attributes: { planta: url } }) });
    const link = tree.root.find(
      ({ type, props: { accessibilityRole, onPress } }) =>
        typeof type !== 'string' && accessibilityRole === 'link' && !!onPress,
    );
    expect(textos(link)).toEqual([url]);
    act(() => link.props.onPress());
    expect(openURL).toHaveBeenCalledWith({ URL: url });
  });

  it('o que não é endereço da web não se toca', async () => {
    await mostrar({
      conversa: conversa({}, { custom_attributes: { planta: 'javascript:alert(1)' } }),
    });
    expect(naFicha('javascript:alert(1)')).toBe(true);
    expect(tree.root.findAll(({ props: { onPress } }) => !!onPress)).toEqual([]);
  });

  // Opened by a push, no other screen has asked for them.
  it('sem as definições, pede uma vez, e só com a Ficha aberta', async () => {
    mockStore = criarStore();
    const pedidas = () =>
      get.mock.calls.filter(([url]) => url === 'custom_attribute_definitions').length;
    await mostrar({ aberta: false, conversa: conversa({}, ANA) });
    expect(pedidas()).toBe(0);
    await mostrar({ aberta: true });
    expect(pedidas()).toBe(1);
    expect(naFicha('Renda familiar')).toBe(true);
    await mostrar({ lead: lead() });
    expect(pedidas()).toBe(1);
  });
});
