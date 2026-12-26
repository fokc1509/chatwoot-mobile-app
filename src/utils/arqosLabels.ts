import { ARQOS_BULK_HIDDEN_LABELS } from '@/constants/arqos';
import { hasCommercialAutomations } from '@/store/attendance/attendanceRules';
import type { Inbox } from '@/types/Inbox';

/**
 * True when any of the inboxes is commercial, the only ones where labels drive the attendance.
 * An inbox that is not loaded counts as commercial: the restriction is the safe side.
 */
export const touchesCommercialInbox = (inboxIds: number[], inboxes: Inbox[]): boolean =>
  inboxIds.some(id => {
    const inbox = inboxes.find(item => item.id === id);
    return !inbox || hasCommercialAutomations(inbox);
  });

/**
 * Labels the bulk picker may offer: with a commercial inbox in the selection, none that moves a
 * conversation to another status or line.
 */
export const bulkSelectableLabels = <T extends { title: string }>(
  labels: T[],
  isCommercial: boolean,
): T[] =>
  isCommercial ? labels.filter(({ title }) => !ARQOS_BULK_HIDDEN_LABELS.includes(title)) : labels;
