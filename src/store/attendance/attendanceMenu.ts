import type { Inbox } from '@/types/Inbox';
import type { ConversationStatus } from '@/types/common/ConversationStatus';
import {
  AGUARDANDO_LANCAMENTO_LABEL,
  LINHA_CORRETOR_LABEL,
  isCommercialInbox,
} from './attendanceRules';
import type { OptionFlow } from './attendanceTypes';

export type AttendanceMenuItem = 'descartar' | 'adiar' | 'ia' | 'agendar' | 'aguardar' | 'retomar';

// Flow opened by each menu item (useAttendanceFlow().open).
export const ATTENDANCE_MENU_FLOWS: Record<
  AttendanceMenuItem,
  Exclude<OptionFlow, 'direct' | 'enviar_msg' | 'discard_request_legacy'>
> = {
  descartar: 'discard',
  adiar: 'adiar',
  ia: 'ia',
  agendar: 'agendar',
  aguardar: 'aguardar',
  retomar: 'retomar',
};

type MenuInput = {
  /** Inbox of the conversation as found in the store (undefined while not loaded). */
  inbox: Inbox | null | undefined;
  status: ConversationStatus | undefined;
  /** Labels of the conversation; they decide Agendar, Aguardar, Retomar and Adiar. */
  labels: string[] | null | undefined;
};

/**
 * Whether the inbox of a conversation still has to be loaded before deciding between the
 * default and the attendance menus (e.g. cold start from a push, before the tabs fetch the
 * inboxes). Unknown inbox is treated as loading, never as non-commercial.
 */
export const isAttendanceInboxLoading = ({ inbox }: Pick<MenuInput, 'inbox'>): boolean => !inbox;

const baseItems = (status: ConversationStatus | undefined): AttendanceMenuItem[] => {
  switch (status) {
    case 'pending':
      return ['descartar'];
    case 'snoozed':
      return [];
    case 'resolved':
      return ['adiar', 'ia'];
    default:
      return ['descartar', 'adiar', 'ia'];
  }
};

/**
 * Status actions for the chat header, the conversation actions screen and the
 * single-conversation menu in the list (port of cw-arqos ResolveAction.vue).
 * - `null`: the inbox is not commercial, keep the default menu.
 * - `[]`: nothing but "open" (reopen) — snoozed conversation without the labels below, or
 *   inbox still loading.
 * Base list per status, before the label rules (as on the web dropdown): pending → Descartar;
 * snoozed → none; resolved → Adiar + IA; open (and unknown status) → Descartar + Adiar + IA.
 * The labels then change that list: the corretor's line adds Agendar in any status and
 * Aguardar when open; a lead awaiting a launch gets Retomar instead of Aguardar and Adiar
 * (it is never snoozed).
 */
export const attendanceMenuItems = ({
  inbox,
  status,
  labels,
}: MenuInput): AttendanceMenuItem[] | null => {
  if (isAttendanceInboxLoading({ inbox })) return [];
  if (!isCommercialInbox(inbox)) return null;
  const base = baseItems(status);
  const aguardando = !!labels?.includes(AGUARDANDO_LANCAMENTO_LABEL);
  const canAgendar = !!labels?.includes(LINHA_CORRETOR_LABEL);
  const canAguardar = canAgendar && status === 'open' && !aguardando;

  const items: AttendanceMenuItem[] = [];
  if (base.includes('descartar')) items.push('descartar');
  if (canAgendar) items.push('agendar');
  if (canAguardar) items.push('aguardar');
  if (aguardando) items.push('retomar');
  if (base.includes('adiar') && !aguardando) items.push('adiar');
  if (base.includes('ia')) items.push('ia');
  return items;
};

/** Chat header status button. */
export type HeaderStatusAction = 'hidden' | 'discard' | 'reopen' | 'resolve';

/**
 * Header status button: stock toggle (resolve when open, otherwise open) for non-commercial inboxes;
 * for commercial ones Descartar when the menu offers it, otherwise reopen (resolved and
 * snoozed, like the web main button). Hidden while the inbox is loading.
 */
export const headerStatusAction = ({ inbox, status, labels }: MenuInput): HeaderStatusAction => {
  if (isAttendanceInboxLoading({ inbox })) return 'hidden';
  const items = attendanceMenuItems({ inbox, status, labels });
  if (items === null) return status === 'open' ? 'resolve' : 'reopen';
  if (status !== 'resolved' && items.includes('descartar')) return 'discard';
  return 'reopen';
};
