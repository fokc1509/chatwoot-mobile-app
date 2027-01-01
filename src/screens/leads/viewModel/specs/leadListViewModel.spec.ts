import type { Lead } from '@/store/lead/leadTypes';

import { buildLeadList, type Row } from '../leadListViewModel';

const lead = (display_id: number, coluna: string, extra: Partial<Lead> = {}) =>
  ({
    display_id,
    coluna,
    subgrupo: null,
    motivo: null,
    nome: `Lead ${display_id}`,
    empreendimento: null,
    ultima_fala: null,
    espera_desde: null,
    adiado_ate: null,
    visita: null,
    retomar: null,
    lembrete: null,
    ...extra,
  }) as Lead;

const parado = (display_id: number, subgrupo: string | null, extra: Partial<Lead> = {}) =>
  lead(display_id, 'parados', { subgrupo, ...extra });

const montar = (leads: Lead[], extra = {}) =>
  buildLeadList({ leads, filtro: 'todos', busca: '', paradosAberto: false, ...extra });

const textoDaLinha = (row: Row) =>
  row.type === 'lead' ? row.lead.display_id : `${row.titulo} ${row.total}`;
const linhas = (leads: Lead[], extra = {}) => montar(leads, extra).rows.map(textoDaLinha);
const ids = (leads: Lead[], extra = {}) =>
  linhas(leads, extra).filter(linha => typeof linha === 'number');
const filtros = (leads: Lead[], extra = {}) =>
  montar(leads, extra).filtros.map(({ titulo, total }) => `${titulo} ${total}`);
const grupo = (leads: Lead[], id: string, extra = {}) =>
  montar(leads, extra).rows.find(row => row.type === 'grupo' && row.id === id);

const CARTEIRA = [
  parado(7, 'adiados'),
  lead(6, 'com_ia'),
  lead(5, 'proposta'),
  lead(4, 'pos_visita'),
  lead(3, 'visita'),
  lead(2, 'atendimento'),
  lead(1, 'precisam'),
];

describe('grupos', () => {
  it('vêm na ordem da web, com a contagem, e Parados recolhido', () => {
    expect(linhas(CARTEIRA)).toEqual([
      'Precisam de você 1',
      1,
      'Em atendimento 1',
      2,
      'Visita marcada 1',
      3,
      'Pós-visita 1',
      4,
      'Em negociação 1',
      5,
      'Com a IA 1',
      6,
      'Parados 1',
    ]);
  });

  it('sem lead não aparecem', () => {
    expect(linhas([lead(1, 'visita')])).toEqual(['Visita marcada 1', 1]);
    expect(linhas([])).toEqual([]);
  });

  it('por dentro seguem a ordem da web', () => {
    const visita = (id: number, quando: string) =>
      lead(id, 'visita', { visita: { quando, status: null, pre_reserva: false } });
    expect(ids([visita(1, '2027-01-09T13:00:00Z'), visita(2, '2027-01-02T12:00:00Z')])).toEqual([
      2, 1,
    ]);
  });

  it('só Parados se recolhe', () => {
    expect(grupo(CARTEIRA, 'parados')).toMatchObject({ recolhivel: true, aberto: false });
    expect(grupo(CARTEIRA, 'precisam')).toMatchObject({ recolhivel: false, aberto: true });
  });

  it('os que esta versão não conhece ficam juntos no fim, em Outros', () => {
    const leads = [lead(8, 'grupo_novo'), lead(9, 'outro_novo'), ...CARTEIRA];
    expect(linhas(leads).slice(-4)).toEqual(['Parados 1', 'Outros 2', 8, 9]);
    expect(grupo(leads, 'outros')).toMatchObject({ tom: 'ardosia', recolhivel: false });
    expect(filtros(leads).at(-1)).toBe('Outros 2');
  });

  it('cada linha tem a sua chave', () => {
    const leads = [...CARTEIRA, parado(10, 'novo'), lead(11, 'novo')];
    const chaves = montar(leads, { paradosAberto: true }).rows.map(({ key }) => key);
    expect(new Set(chaves).size).toBe(chaves.length);
  });
});

describe('Parados aberto', () => {
  const PARADOS = [
    parado(1, 'subgrupo_novo'),
    parado(2, 'fora_chatwoot'),
    parado(3, 'aguardando_lancamento'),
    parado(4, 'adiados', { adiado_ate: '2027-01-20T12:00:00Z' }),
    parado(5, 'adiados', { adiado_ate: '2027-01-10T12:00:00Z' }),
    parado(6, 'lembrar_depois'),
    parado(7, null),
  ];

  it('divide-se nos quatro subgrupos da web, com o desconhecido no fim', () => {
    expect(linhas(PARADOS, { paradosAberto: true })).toEqual([
      'Parados 7',
      'Lembrar depois 1',
      6,
      'Em espera 2',
      5,
      4,
      'Aguardando lançamento 1',
      3,
      'Fora do Chatwoot 1',
      2,
      'Outros 2',
      1,
      7,
    ]);
  });

  it('subgrupo vazio não aparece', () => {
    expect(linhas([parado(1, 'adiados')], { paradosAberto: true })).toEqual([
      'Parados 1',
      'Em espera 1',
      1,
    ]);
  });
});

describe('filtros', () => {
  it('são Todos e um por grupo com lead, com a contagem e o tom', () => {
    const leads = [lead(1, 'precisam'), lead(2, 'atendimento'), lead(3, 'atendimento')];
    expect(montar(leads).filtros).toEqual([
      { id: 'todos', titulo: 'Todos', tom: 'ardosia', total: 3 },
      { id: 'precisam', titulo: 'Precisam de você', tom: 'ambar', total: 1 },
      { id: 'atendimento', titulo: 'Em atendimento', tom: 'ardosia', total: 2 },
    ]);
  });

  it('mostram só o grupo, sem tirar os outros filtros', () => {
    expect(linhas(CARTEIRA, { filtro: 'visita' })).toEqual(['Visita marcada 1', 3]);
    expect(filtros(CARTEIRA, { filtro: 'visita' })).toEqual(filtros(CARTEIRA));
  });

  it('Parados filtrado vem aberto, sem o botão de recolher', () => {
    expect(linhas(CARTEIRA, { filtro: 'parados' })).toEqual(['Parados 1', 'Em espera 1', 7]);
    expect(grupo(CARTEIRA, 'parados', { filtro: 'parados' })).toMatchObject({
      recolhivel: false,
      aberto: true,
    });
  });

  it('se o grupo esvaziar, volta a Todos', () => {
    const leads = [lead(1, 'precisam'), lead(2, 'atendimento')];
    expect(montar(leads, { filtro: 'visita' }).filtroAtivo).toBe('todos');
    expect(ids(leads, { filtro: 'visita' })).toEqual([1, 2]);
    expect(montar(leads, { filtro: 'precisam' }).filtroAtivo).toBe('precisam');
  });
});

describe('busca', () => {
  const LEADS = [
    lead(1, 'precisam', { nome: 'José Lima' }),
    lead(2, 'atendimento', { nome: 'Ana', empreendimento: 'Vista Mar' }),
    lead(3, 'atendimento', { nome: 'Bruno', empreendimento: ['Torre Azul', 'Jardim São João'] }),
    lead(4, 'atendimento', { nome: null, empreendimento: 1509 as unknown as string }),
    parado(5, 'fora_chatwoot', { nome: 'Caio' }),
  ];

  it.each([
    ['jose', [1]],
    ['  JOSÉ ', [1]],
    ['vista', [2]],
    ['sao joao', [3]],
    ['1509', [4]],
    ['caio', [5]],
    ['null', []],
    ['zzz', []],
  ])('"%s" acha %j', (busca, achados) => {
    expect(ids(LEADS, { busca })).toEqual(achados);
  });

  it('abre Parados só enquanto durar, sem o botão de recolher', () => {
    expect(grupo(LEADS, 'parados', { busca: 'caio' })).toMatchObject({
      recolhivel: false,
      aberto: true,
    });
    expect(ids(LEADS, { busca: '   ' })).not.toContain(5);
  });

  it('as contagens dos filtros são as do que foi achado', () => {
    expect(filtros(LEADS, { busca: 'a' })).toEqual([
      'Todos 4',
      'Precisam de você 1',
      'Em atendimento 2',
      'Parados 1',
    ]);
  });

  it('vale junto com o filtro', () => {
    const juntos = { filtro: 'atendimento', busca: 'ana' };
    expect(montar(LEADS, juntos).filtroAtivo).toBe('atendimento');
    expect(ids(LEADS, juntos)).toEqual([2]);
  });

  it('sem nada no grupo filtrado mas com achados fora dele, mostra Todos', () => {
    const fora = { filtro: 'precisam', busca: 'ana' };
    expect(montar(LEADS, fora).filtroAtivo).toBe('todos');
    expect(ids(LEADS, fora)).toEqual([2]);
    expect(filtros(LEADS, fora)).toEqual(['Todos 1', 'Em atendimento 1']);
  });

  it('sem nada em lugar nenhum, o filtro continua à vista', () => {
    const semNada = { filtro: 'precisam', busca: 'zzz' };
    expect(montar(LEADS, semNada)).toMatchObject({ filtroAtivo: 'precisam', rows: [] });
    expect(filtros(LEADS, semNada)).toEqual(['Todos 0', 'Precisam de você 0']);
  });
});
