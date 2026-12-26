import { VOICE_CALL_PROVIDERS } from '@/constants';
import type { LiveCallInput } from '@/store/call/callTypes';
import type { Inbox } from '@/types/Inbox';

import type { ArqosIncomingEvent, ArqosPendingCall } from './arqosCallTypes';

const META_PROVIDER = 'meta';

/** An Arqos API inbox that takes calls through Meta. */
export const hasArqosMetaCalling = (inbox: Inbox | undefined): boolean =>
  inbox?.callingEnabled === true && inbox.whatsappCallingConfig?.provider === META_PROVIDER;

/** The call to ring for an incoming event or pending item; null when the app cannot answer it. */
export const arqosIncomingToCall = (
  event: ArqosIncomingEvent | ArqosPendingCall,
  now: number,
): LiveCallInput | null => {
  const { provider, sdp, ring_seconds: ringSeconds } = event;
  const direction = 'direction' in event ? event.direction : undefined;
  if (provider !== META_PROVIDER || !sdp) return null;
  // Every call request needs both.
  if (!event.call_id || !event.inbox_id) return null;
  if (!ringSeconds || ringSeconds <= 0) return null;
  if (direction && direction !== 'inbound') return null;

  return {
    callSid: event.call_id,
    backend: 'arqos',
    // The native module only knows upstream's provider values.
    provider: VOICE_CALL_PROVIDERS.WHATSAPP,
    callDirection: 'inbound',
    inboxId: event.inbox_id,
    accountId: event.account_id,
    conversationDisplayId: event.conversation_id,
    sdpOffer: sdp,
    caller: { name: event.contact_name, phone: event.from },
    ringExpiresAt: now + ringSeconds * 1000,
  };
};
