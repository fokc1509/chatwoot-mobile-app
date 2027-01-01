import type { Lead } from './leadTypes';

type Compare = (a: Lead, b: Lead) => number;
type Time = string | null | undefined;

// The server does not sort. Times come in ISO 8601 UTC, so the order of the text is the order of
// time; without a time, last.
const byTime =
  (timeOf: (lead: Lead) => Time, direction: 1 | -1): Compare =>
  (a, b) => {
    const [x, y] = [timeOf(a), timeOf(b)];
    if (!x || !y) return Number(!x) - Number(!y);
    if (x === y) return 0;
    return x < y ? -direction : direction;
  };

const latestMessage = byTime(lead => lead.ultima_fala?.em, -1);

// In `retomar_contato` no lead is waiting: what counts is the broker's silence.
const waitingSince = (lead: Lead): Time => {
  if (lead.motivo === 'lembrete') return lead.lembrete?.quando;
  return lead.motivo === 'retomar_contato' ? lead.retomar?.desde : lead.espera_desde;
};

const returnsAt = (lead: Lead): Time =>
  lead.subgrupo === 'lembrar_depois' ? lead.lembrete?.quando : lead.adiado_ate;

const ORDER_BY_GROUP = new Map<string, Compare[]>([
  [
    'precisam',
    [
      byTime(lead => lead.retomar?.devolve_em, 1),
      byTime(lead => (lead.visita_atrasada ? lead.visita?.quando : null), 1),
      byTime(waitingSince, 1),
    ],
  ],
  ['visita', [byTime(lead => lead.visita?.quando, 1)]],
  ['parados', [byTime(returnsAt, 1), latestMessage]],
]);

/**
 * The leads of one group (`coluna`) in the order the broker should see them. Every other group,
 * also one this version does not know, goes by the most recent message. `display_id` breaks ties,
 * so a card does not change place between reloads.
 */
export const sortLeads = (coluna: string, leads: Lead[]): Lead[] => {
  const criteria = ORDER_BY_GROUP.get(coluna) ?? [latestMessage];
  return [...leads].sort(
    (a, b) =>
      criteria.reduce((order, compare) => order || compare(a, b), 0) || a.display_id - b.display_id,
  );
};
