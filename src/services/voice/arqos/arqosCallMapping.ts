import { VOICE_CALL_PROVIDERS } from '@/constants';
import type { LiveCallInput } from '@/store/call/callTypes';
import type { Inbox } from '@/types/Inbox';

import type { ArqosIncomingEvent, ArqosPendingCall } from './arqosCallTypes';

const META_PROVIDER = 'meta';
const WZZ_PROVIDER = 'wzz';

const callsThrough = (inbox: Inbox | undefined, provider: string): boolean =>
  inbox?.callingEnabled === true && inbox.whatsappCallingConfig?.provider === provider;

/** An Arqos API inbox that takes calls through Meta. */
export const hasArqosMetaCalling = (inbox: Inbox | undefined): boolean =>
  callsThrough(inbox, META_PROVIDER);

/**
 * An Arqos API inbox that takes calls through ZuckZap. The app can only take part in them when
 * the server has the converter (see `selectHasConverter`).
 */
export const hasArqosWzzCalling = (inbox: Inbox | undefined): boolean =>
  callsThrough(inbox, WZZ_PROVIDER);

/** Either of the two, by configuration. */
export const hasArqosCalling = (inbox: Inbox | undefined): boolean =>
  hasArqosMetaCalling(inbox) || hasArqosWzzCalling(inbox);

/** The call to ring for an incoming event or pending item; null when the app cannot answer it. */
export const arqosIncomingToCall = (
  event: ArqosIncomingEvent | ArqosPendingCall,
  now: number,
): LiveCallInput | null => {
  const { provider, sdp, ring_seconds: ringSeconds } = event;
  const direction = 'direction' in event ? event.direction : undefined;
  const isWzz = provider === WZZ_PROVIDER;
  // Meta brings the offer; for ZuckZap the app makes it.
  if (!isWzz && (provider !== META_PROVIDER || !sdp)) return null;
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
    ...(isWzz ? { media: 'wzz' as const } : { sdpOffer: sdp ?? undefined }),
    caller: { name: event.contact_name, phone: event.from },
    ringExpiresAt: now + ringSeconds * 1000,
  };
};
