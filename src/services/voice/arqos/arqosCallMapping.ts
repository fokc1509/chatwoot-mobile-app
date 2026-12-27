import { VOICE_CALL_PROVIDERS } from '@/constants';
import type { LiveCallInput } from '@/store/call/callTypes';
import type { Inbox } from '@/types/Inbox';

import type {
  ArqosIncomingEvent,
  ArqosPendingCall,
  CallLine,
  LineProvider,
} from './arqosCallTypes';

const META_PROVIDER = 'meta';
const WZZ_PROVIDER = 'wzz';

const LINES: CallLine[] = ['primary', 'secondary'];

/**
 * The provider of an inbox's call line; null when the line does not exist or is off. As on the
 * server, an inbox with calling off has no line at all.
 */
export const lineProvider = (inbox: Inbox | undefined, line: CallLine): LineProvider | null => {
  if (inbox?.callingEnabled !== true) return null;
  const config = inbox.whatsappCallingConfig;
  const secondary = config?.secondary?.enabled === true ? config.secondary : undefined;
  const provider = line === 'secondary' ? secondary?.provider : config?.provider;
  return provider === META_PROVIDER || provider === WZZ_PROVIDER ? provider : null;
};

/** The lines through which an inbox takes calls, by configuration. */
export const inboxLines = (inbox: Inbox | undefined): CallLine[] =>
  LINES.filter(line => lineProvider(inbox, line) !== null);

/** Those of `inboxLines` that go through ZuckZap, each with a converter of its own. */
export const wzzLines = (inbox: Inbox | undefined): CallLine[] =>
  LINES.filter(line => lineProvider(inbox, line) === WZZ_PROVIDER);

/** An Arqos API inbox whose primary line takes calls through Meta. */
export const hasArqosMetaCalling = (inbox: Inbox | undefined): boolean =>
  lineProvider(inbox, 'primary') === META_PROVIDER;

/**
 * An Arqos API inbox whose primary line takes calls through ZuckZap. The app can only take part in
 * them when the server has the converter (see `selectHasConverter`).
 */
export const hasArqosWzzCalling = (inbox: Inbox | undefined): boolean =>
  lineProvider(inbox, 'primary') === WZZ_PROVIDER;

/** The primary line takes calls through either of the two, by configuration. */
export const hasArqosCalling = (inbox: Inbox | undefined): boolean =>
  lineProvider(inbox, 'primary') !== null;

/** Any line takes calls, by configuration. */
export const hasAnyArqosCalling = (inbox: Inbox | undefined): boolean =>
  inboxLines(inbox).length > 0;

/** Any line takes calls through ZuckZap. */
export const hasAnyWzzLine = (inbox: Inbox | undefined): boolean => wzzLines(inbox).length > 0;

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
    ...(event.line === 'secondary' ? { line: event.line } : {}),
    ...(isWzz ? { media: 'wzz' as const } : { sdpOffer: sdp ?? undefined }),
    caller: { name: event.contact_name, phone: event.from },
    ringExpiresAt: now + ringSeconds * 1000,
  };
};
