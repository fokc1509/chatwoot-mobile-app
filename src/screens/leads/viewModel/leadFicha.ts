import i18n from '@/i18n';
import type { Lead, LeadVisita } from '@/store/lead/leadTypes';
import type { Agent, Contact, Conversation, CustomAttribute } from '@/types';
import { formatAttributeValue } from '@/utils/attributeUtils';
import { toCustomAttributeKey } from '@/utils/camelCaseKeys';
import { instantOf, spParts, type SpDateTime } from '@/utils/saoPaulo';

import { visitaVenceu } from './leadTexto';

// The texts of the web's `LeadFicha.vue`, with the same rules.

const ETAPAS_VIVIDAS = [
  'preco',
  'imagens',
  'plantas',
  'localizacao',
  'visitar',
  'visitaagendada',
  'visitarealizada',
  'simulacao',
  'precadastro',
  'reserva',
];

const doisDigitos = (numero: number) => String(numero).padStart(2, '0');

/** "30/12/2026" */
const dataCompleta = ({ year, month, day }: Pick<SpDateTime, 'year' | 'month' | 'day'>) =>
  `${i18n.t('ARQOS_LEADS.DIA.DATA', { dia: doisDigitos(day), mes: doisDigitos(month) })}/${year}`;

export interface VisitaDaFicha {
  quando: string;
  /** Empty while the conversation does not know the visit: who confirmed it is there. */
  situacao: string;
  semConfirmacao: boolean;
}

/** `visita_agendada` of the conversation. `por` is the id of who confirmed the visit, or "lead". */
interface VisitaAgendada {
  por?: number | string;
  status?: string | null;
}

type Agente = Pick<Agent, 'id' | 'name'>;

const texto = (key: string, params = {}) => i18n.t(`ARQOS_LEADS.FICHA.${key}`, params);

const situacaoDaVisita = (
  visita: LeadVisita,
  { etapa, atualizada_em }: Lead,
  { customAttributes, updatedAt }: Conversation,
  agentes: Agente[],
  agora: number,
): string => {
  const passou = visitaVenceu(visita.quando, agora);
  if (visita.pre_reserva) return texto(passou ? 'NAO_CONFIRMADA' : 'VISITA_A_CONFIRMAR');

  // The list and the conversation arrive by different ways: the status of the newest counts.
  const agendada = customAttributes?.visitaAgendada as VisitaAgendada | undefined;
  const aListaENova = updatedAt !== undefined && atualizada_em > updatedAt;
  const status = (!aListaENova && agendada?.status) || visita.status;
  if (status === 'nao_compareceu') return texto('NAO_COMPARECEU');
  // In a later stage the CRM already counts the visit as made.
  if (passou && status !== 'realizada' && etapa === 'atendimento') return texto('VENCIDA');
  if (!agendada) return '';

  const { por } = agendada;
  if (por === 'lead' || status === 'confirmada_lead') return texto('CONFIRMADA_LEAD');
  const nome = agentes.find(({ id }) => id === por)?.name;
  return nome ? texto('CONFIRMADA_POR', { nome }) : texto('CONFIRMADA_CORRETOR');
};

/** Null without a visit, or with one whose date cannot be read. */
export const visitaDaFicha = (
  lead: Lead,
  conversa: Conversation,
  agentes: Agente[],
  agora: number,
): VisitaDaFicha | null => {
  const { visita } = lead;
  if (!visita || Number.isNaN(instantOf(visita.quando))) return null;

  const partes = spParts(visita.quando);
  return {
    quando: `${dataCompleta(partes)}, ${doisDigitos(partes.hour)}:${doisDigitos(partes.minute)}`,
    situacao: situacaoDaVisita(visita, lead, conversa, agentes, agora),
    semConfirmacao: lead.visita_sem_confirmacao,
  };
};

export interface CampoDoContato {
  rotulo: string;
  valor: string;
  /** What a tap opens: only a web address. */
  url?: string;
}

const ISO = /^\d{4}-\d{2}-\d{2}/;

const valorDoAtributo = (tipo: string, valor: unknown): string => {
  if (tipo === 'checkbox' && valor != null && valor !== '') {
    return texto(valor === true || valor === 'true' ? 'SIM' : 'NAO');
  }
  if (tipo === 'date' && typeof valor === 'string' && ISO.test(valor)) {
    const data = new Date(valor);
    // A day with no time: in UTC it is the same everywhere. What cannot be read is shown as it is.
    if (!Number.isNaN(data.getTime())) {
      return dataCompleta({
        year: data.getUTCFullYear(),
        month: data.getUTCMonth() + 1,
        day: data.getUTCDate(),
      });
    }
  }
  return Array.isArray(valor)
    ? valor.map(formatAttributeValue).filter(Boolean).join(', ')
    : formatAttributeValue(valor);
};

/** Phone, e-mail and the filled attributes, by the type of each. */
export const camposDoContato = (
  contato: Contact | undefined,
  definicoes: CustomAttribute[],
): CampoDoContato[] => {
  const atributos: Record<string, unknown> = contato?.customAttributes ?? {};
  return [
    { rotulo: texto('TELEFONE'), valor: contato?.phoneNumber ?? '' },
    { rotulo: texto('EMAIL'), valor: contato?.email ?? '' },
    ...definicoes.map(({ attributeKey, attributeDisplayName, attributeDisplayType }) => {
      const valor = valorDoAtributo(
        attributeDisplayType,
        atributos[toCustomAttributeKey(attributeKey)],
      ).trim();
      const abre = attributeDisplayType === 'link' && /^https?:\/\//i.test(valor);
      return { rotulo: attributeDisplayName, valor, ...(abre && { url: valor }) };
    }),
  ].filter(({ valor }) => valor.trim());
};

/** The stages the lead has been through, by the `stage:` labels of the conversation. */
export const etapasVividas = (etiquetas: string[] | undefined): string[] =>
  ETAPAS_VIVIDAS.filter(etapa => etiquetas?.includes(`stage:${etapa}`)).map(etapa =>
    texto(`ETAPA.${etapa.toUpperCase()}`),
  );
