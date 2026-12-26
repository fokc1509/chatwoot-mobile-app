import { ARQOS_BULK_HIDDEN_LABELS } from '@/constants/arqos';

/** Labels the bulk picker may offer: none that moves a conversation to another status or line. */
export const bulkSelectableLabels = <T extends { title: string }>(labels: T[]): T[] =>
  labels.filter(({ title }) => !ARQOS_BULK_HIDDEN_LABELS.includes(title));
