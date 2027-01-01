import i18n from '@/i18n';
import { sortLeads } from '@/store/lead/leadOrder';
import type { Lead } from '@/store/lead/leadTypes';

import { empreendimentoDe } from './leadTexto';
import { tomDaColuna, type Tone } from './leadTones';

// The groups of the web's `colunas.js`, in the order of the screen.
const COLUNAS = [
  'precisam',
  'atendimento',
  'visita',
  'pos_visita',
  'proposta',
  'com_ia',
  'parados',
];
const SUBGRUPOS = ['lembrar_depois', 'adiados', 'aguardando_lancamento', 'fora_chatwoot'];
/** Where the leads of a group this version does not know go, after all the others. */
const OUTROS = 'outros';
export const TODOS = 'todos';

export interface Filtro {
  id: string;
  titulo: string;
  tom: Tone;
  total: number;
}

export interface GrupoRow extends Filtro {
  type: 'grupo';
  key: string;
  /** Only Parados closes, and not while the filter or the search needs it open. */
  recolhivel: boolean;
  aberto: boolean;
}

export interface SubgrupoRow {
  type: 'subgrupo';
  key: string;
  titulo: string;
  total: number;
}

export interface LeadRow {
  type: 'lead';
  key: string;
  lead: Lead;
}

export type Row = GrupoRow | SubgrupoRow | LeadRow;

// The combining marks that NFD takes apart. Written as a range because not every Hermes has `\p{M}`.
const ACENTOS = /[\u0300-\u036f]/g;

const semAcento = (texto: string): string =>
  texto.normalize('NFD').replace(ACENTOS, '').toLowerCase();

const tituloDe = (tipo: 'COLUNA' | 'SUBGRUPO', id: string): string =>
  i18n.t(`ARQOS_LEADS.${tipo}.${id.toUpperCase()}`);

/** The leads of each known code, in that order, and at the end those of any other; no empty part. */
const repartir = (leads: Lead[], codigos: string[], codigoDe: (lead: Lead) => string | null) => {
  const partes = new Map<string, Lead[]>([...codigos, OUTROS].map(id => [id, []]));
  for (const lead of leads) {
    (partes.get(codigoDe(lead) ?? OUTROS) ?? partes.get(OUTROS)!).push(lead);
  }
  return [...partes]
    .map(([id, daParte]) => ({ id, leads: daParte }))
    .filter(parte => parte.leads.length > 0);
};

const linhasDosLeads = (leads: Lead[]): LeadRow[] =>
  leads.map(lead => ({ type: 'lead', key: `lead-${lead.display_id}`, lead }));

const linhasDosParados = (leads: Lead[]): Row[] =>
  repartir(leads, SUBGRUPOS, lead => lead.subgrupo).flatMap(({ id, leads: doSubgrupo }) => [
    {
      type: 'subgrupo' as const,
      key: `subgrupo-${id}`,
      titulo: tituloDe('SUBGRUPO', id),
      total: doSubgrupo.length,
    },
    ...linhasDosLeads(doSubgrupo),
  ]);

interface Pedido {
  leads: Lead[];
  /** `TODOS` or the id of a group. */
  filtro: string;
  busca: string;
  paradosAberto: boolean;
}

const porColuna = (leads: Lead[]) => repartir(leads, COLUNAS, lead => lead.coluna);
const temGrupo = (grupos: { id: string }[], filtro: string) =>
  grupos.some(({ id }) => id === filtro);

/** The chosen filter, or `TODOS` once its group has no lead left. */
export const filtroDaCarteira = (leads: Lead[], filtro: string): string =>
  temGrupo(porColuna(leads), filtro) ? filtro : TODOS;

/** What the list shows. The group of each lead is the one the server sends. */
export const buildLeadList = ({
  leads,
  filtro,
  busca,
  paradosAberto,
}: Pedido): { filtros: Filtro[]; rows: Row[]; filtroAtivo: string } => {
  const termo = semAcento(busca.trim());
  const achados = leads.filter(lead =>
    [lead.nome ?? '', empreendimentoDe(lead)].some(campo => semAcento(campo).includes(termo)),
  );
  const grupos = porColuna(achados);

  // What the search finds only in other groups would be hidden by the filter.
  const soForaDoFiltro = achados.length > 0 && !temGrupo(grupos, filtro);
  const filtroAtivo = soForaDoFiltro ? TODOS : filtroDaCarteira(leads, filtro);

  const filtroDe = (id: string): Filtro => ({
    id,
    titulo: tituloDe('COLUNA', id),
    tom: tomDaColuna(id),
    total: grupos.find(grupo => grupo.id === id)?.leads.length ?? 0,
  });
  const filtros = [
    {
      id: TODOS,
      titulo: i18n.t('ARQOS_LEADS.FILTRO.TODOS'),
      tom: 'ardosia' as const,
      total: achados.length,
    },
    ...[...COLUNAS, OUTROS].map(filtroDe).filter(({ id, total }) => total || id === filtroAtivo),
  ];

  const rows = grupos
    .filter(({ id }) => filtroAtivo === TODOS || id === filtroAtivo)
    .flatMap(({ id, leads: doGrupo }): Row[] => {
      const recolhivel = id === 'parados' && filtroAtivo === TODOS && !termo;
      const aberto = !recolhivel || paradosAberto;
      const ordenados = sortLeads(id, doGrupo);
      const conteudo = id === 'parados' ? linhasDosParados(ordenados) : linhasDosLeads(ordenados);
      return [
        { type: 'grupo', key: `grupo-${id}`, ...filtroDe(id), recolhivel, aberto },
        ...(aberto ? conteudo : []),
      ];
    });

  return { filtros, rows, filtroAtivo };
};
