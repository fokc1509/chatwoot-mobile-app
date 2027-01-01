import i18n from '@/i18n';
import type { Prazo } from '@/store/lead/leadTypes';
import { instantOf, spParts, spToUtc } from '@/utils/saoPaulo';

import { diaDoAno, prazoVencido, quandoPorExtenso } from './leadTexto';
import type { Tone } from './leadTones';

// The rules of the web's `helpers/lembrete.js` and the texts of `LembrarDepoisDialog.vue`.

const MINUTO_MS = 60000;
const LIMITE_DIAS = 90;

export type OpcaoDeLembrete = 'HOJE' | 'AMANHA' | 'TRES_DIAS';

/** A São Paulo time, `dias` days from now. */
const as = (agora: number, dias: number, hour: number, minute = 0): Date => {
  const { year, month, day } = spParts(agora);
  return spToUtc({ year, month, day: day + dias, hour, minute });
};

export const amanhaCedo = (agora: number): Date => as(agora, 1, 9);

/** "Hoje à tarde" is at 15h, and offered only up to 14h. */
export const opcoesDeLembrete = (agora: number): { id: OpcaoDeLembrete; quando: Date }[] => [
  ...(agora <= as(agora, 0, 14).getTime()
    ? [{ id: 'HOJE' as const, quando: as(agora, 0, 15) }]
    : []),
  { id: 'AMANHA', quando: amanhaCedo(agora) },
  { id: 'TRES_DIAS', quando: as(agora, 3, 9) },
];

/** What the server accepts for a free date. */
export const limites = (agora: number): { min: Date; max: Date } => ({
  min: new Date(agora),
  max: as(agora, LIMITE_DIAS, 23, 59),
});

/** The chosen date, in the minute the screen shows; null without one, in the past or over the limit. */
export const dataLivre = (escolhida: Date | null, agora: number): Date | null => {
  if (!escolhida) return null;
  const quando = Math.floor(escolhida.getTime() / MINUTO_MS) * MINUTO_MS;
  return quando > agora && quando <= limites(agora).max.getTime() ? new Date(quando) : null;
};

/** The deadlines that end in a check, which the reminder does not postpone. */
const terminaEmCobranca = ({ tipo }: Prazo): boolean => tipo === 'prazo' || tipo === 'cobranca';

export const depoisDoPrazo = (quando: Date | null, prazo: Prazo | null): boolean =>
  !!quando && !!prazo && terminaEmCobranca(prazo) && quando.getTime() > instantOf(prazo.em);

export interface QuadroDoPrazo {
  titulo?: string;
  texto: string;
  /** `ambar` when the deadline ends in a check. */
  tom: Extract<Tone, 'ambar' | 'ardosia'>;
}

const textosDoQuadro = (prazo: Prazo, agora: number): Omit<QuadroDoPrazo, 'tom'> | null => {
  const t = (key: string, quando?: string) =>
    i18n.t(`ARQOS_LEADS.LEMBRAR.QUADRO.${key}`, { quando });
  const quando = quandoPorExtenso(prazo.em, agora);
  const vencido = prazoVencido(prazo, agora);

  switch (prazo.tipo) {
    case 'prazo':
      return vencido
        ? { titulo: t('VENCIDO'), texto: t('VENCIDO_DEPOIS') }
        : { titulo: t('PRAZO', quando), texto: t('PRAZO_DEPOIS') };
    case 'cobranca':
      return vencido
        ? { titulo: t('COBRANCA_VENCIDA', quando), texto: t('COBRANCA_VENCIDA_DEPOIS') }
        : { texto: t('COBRANCA', quando) };
    case 'visita':
      return { texto: t('VISITA', quando) };
    case 'mantido':
      return { texto: t('MANTIDO', diaDoAno(prazo.em)) };
    default:
      return null;
  }
};

/** The situation of the lead; null without a deadline that can be told, never an uncertain date. */
export const quadroDoPrazo = (prazo: Prazo | null, agora: number): QuadroDoPrazo | null => {
  if (!prazo || Number.isNaN(instantOf(prazo.em))) return null;
  const textos = textosDoQuadro(prazo, agora);
  return textos && { ...textos, tom: terminaEmCobranca(prazo) ? 'ambar' : 'ardosia' };
};
