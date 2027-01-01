import { VOICE_CALL_PROVIDERS } from '@/constants';
import type { CallerSnapshot, LiveCallInput } from '@/store/call/callTypes';
import type { Conversation } from '@/types';

import type { CallLine } from './arqosCallTypes';

/** An answer must choose its DTLS role; Meta may leave it open, which WebRTC refuses. */
export const fixAnswerSetup = (sdp: string): string =>
  sdp.replace(/a=setup:actpass/g, 'a=setup:active');

type OutboundCall = {
  callId: string;
  accountId: number;
  conversationDisplayId: number;
  inboxId: number;
  caller?: CallerSnapshot | null;
  // Absent for Meta.
  media?: 'wzz';
  // Absent for the primary.
  line?: CallLine;
};

/** The store's entry for a call this user made. */
export const arqosOutboundCall = ({ callId, ...call }: OutboundCall): LiveCallInput => ({
  ...call,
  callSid: callId,
  backend: 'arqos',
  // The native module only knows upstream's provider values.
  provider: VOICE_CALL_PROVIDERS.WHATSAPP,
  callDirection: 'outbound',
});

/** Who the call screen shows when the user calls the contact of a conversation. */
export const arqosCallerOf = (
  conversation: Conversation | undefined,
): CallerSnapshot | undefined => {
  const contact = conversation?.meta?.sender;
  if (!contact) return undefined;
  return { name: contact.name, phone: contact.phoneNumber, avatar: contact.thumbnail };
};
