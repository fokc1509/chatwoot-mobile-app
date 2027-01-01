import { MESSAGE_TYPES } from '@/constants';
import type { Conversation } from '@/types/Conversation';
import type { Inbox } from '@/types/Inbox';
import { isAWhatsAppChannel } from '@/utils/inboxUtils';

// The 24-hour reply window, by the rules of the web's `janela.js`.

const HORA_MS = 3_600_000;

export interface Janela {
  aberta: boolean;
  /** Milliseconds; null when closed, or when there is no time to tell. */
  fechaEm: number | null;
}

type ConversaDaJanela = Pick<
  Conversation,
  'canReply' | 'janela24H' | 'lastActivityAt' | 'messages'
>;

const horasDaJanela = (inbox: Inbox | undefined): number | null => {
  if (inbox?.channelType === 'Channel::Api') {
    return parseInt(String(inbox.additionalAttributes?.agentReplyTimeWindow), 10);
  }
  return isAWhatsAppChannel(inbox) ? 24 : null;
};

/** Null when the inbox has no window: then only `canReply` counts. */
export const janelaDeResposta = (
  { canReply, janela24H, lastActivityAt, messages }: ConversaDaJanela,
  inbox: Inbox | undefined,
  agora: number,
): Janela | null => {
  // The server's own mark, in the official WhatsApp inboxes: null or past, it is closed.
  if (janela24H?.lida) {
    const fechaEm = (janela24H.ate ?? 0) * 1000;
    const aberta = !!canReply && fechaEm > agora;
    return { aberta, fechaEm: aberta ? fechaEm : null };
  }

  const horas = horasDaJanela(inbox);
  if (!horas || !(horas > 0)) return null;

  const falas = messages.filter(
    message => message.messageType === MESSAGE_TYPES.INCOMING && !message.private,
  );
  // The newest message may not be loaded yet, and it may be the lead's.
  const faltaMensagem = lastActivityAt > Math.max(...messages.map(({ createdAt }) => createdAt));
  const fechaEm =
    falas.length && !faltaMensagem
      ? Math.max(...falas.map(({ createdAt }) => createdAt)) * 1000 + horas * HORA_MS
      : null;
  const aberta = !!canReply && (fechaEm === null || fechaEm > agora);
  return { aberta, fechaEm: aberta ? fechaEm : null };
};
