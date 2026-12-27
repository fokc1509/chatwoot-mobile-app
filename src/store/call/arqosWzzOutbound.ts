import {
  hasArqosMetaCalling,
  hasArqosWzzCalling,
  lineProvider,
} from '@/services/voice/arqos/arqosCallMapping';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { CallLine } from '@/services/voice/arqos/arqosCallTypes';
import { wzzOfferOptions } from '@/services/voice/callDebug';
import { callEngine } from '@/services/voice/callEngine';
import { callLogger } from '@/services/voice/callLogger';
import type { AppDispatch, RootState } from '@/store';
import { selectConversationById } from '@/store/conversation/conversationSelectors';
import { inboxActions } from '@/store/inbox/inboxActions';
import { selectAllInboxes } from '@/store/inbox/inboxSelectors';
import { getHttpStatus } from '@/utils/httpUtils';
import { getSubscriptionDeviceId } from '@/utils/subscriptionDeviceId';

import { ensureConverter, lineRtcConfig } from './arqosConverter';
import { selectHasConverter } from './arqosConverterSlice';
import { reloadInboxes } from './arqosInboxReload';
import type { StartArqosCallParams } from './arqosOutboundActions';

type Store = { dispatch: AppDispatch; getState: () => RootState };

/**
 * `unavailable`: a wzz line without converter, an alternate line that the inbox does not have, or an
 * inbox that could not be identified.
 */
export type OutboundMedia =
  | { kind: 'meta' }
  | { kind: 'wzz'; inboxId: number }
  | { kind: 'unavailable' };

const knownInboxId = (
  { inboxId, conversationDisplayId }: StartArqosCallParams,
  { getState }: Store,
): number | undefined =>
  inboxId ?? selectConversationById(getState(), conversationDisplayId)?.inboxId;

const decideMedia = (
  params: StartArqosCallParams,
  store: Store,
): OutboundMedia | Promise<OutboundMedia> => {
  const { accountId, conversationDisplayId, line = 'primary' } = params;
  const isPrimary = line === 'primary';
  const inboxes = selectAllInboxes(store.getState());
  // Not loaded: whether the call would go through ZuckZap is unknown.
  if (!inboxes.length) return { kind: 'unavailable' };
  if (isPrimary && !inboxes.some(hasArqosWzzCalling)) return { kind: 'meta' };

  const mediaOf = (inboxId: number | undefined): OutboundMedia | Promise<OutboundMedia> => {
    const inbox = inboxes.find(({ id }) => id === inboxId);
    if (!inbox) return { kind: 'unavailable' };
    const provider = lineProvider(inbox, line);
    if (provider !== 'wzz') {
      return { kind: isPrimary || provider === 'meta' ? 'meta' : 'unavailable' };
    }
    const wzz: OutboundMedia = { kind: 'wzz', inboxId: inbox.id };
    if (selectHasConverter(store.getState(), inbox.id, undefined, line)) return wzz;
    return ensureConverter(store, { inboxId: inbox.id, accountId, line }).then(hasConverter =>
      hasConverter ? wzz : { kind: 'unavailable' },
    );
  };

  const known = knownInboxId(params, store);
  if (known) return mediaOf(known);
  return ArqosCallService.callState(conversationDisplayId, accountId).then(
    state => mediaOf(state.inbox_id),
    error => {
      callLogger.debug(`arqos outbound inbox: failed (${getHttpStatus(error)})`, '-');
      // Should the call be a ZuckZap one, the response of Meta's `connect` tells, and it is ended.
      const isMetaLikely = isPrimary && inboxes.some(hasArqosMetaCalling);
      return { kind: isMetaLikely ? 'meta' : 'unavailable' };
    },
  );
};

/**
 * For a line that the server just offered, which may be newer than what the app knows: the inboxes
 * are loaded again once, and an earlier answer that it has no converter does not count.
 */
const decideOfferedMedia = async (
  params: StartArqosCallParams,
  store: Store,
): Promise<OutboundMedia> => {
  const { accountId, conversationDisplayId, line = 'primary', expectedProvider } = params;
  let inboxId = knownInboxId(params, store);
  if (!inboxId) {
    try {
      inboxId = (await ArqosCallService.callState(conversationDisplayId, accountId)).inbox_id;
    } catch (error) {
      callLogger.debug(`arqos outbound inbox: failed (${getHttpStatus(error)})`, '-');
    }
  }
  if (!inboxId) return { kind: 'unavailable' };
  const isKnown = () => {
    const inbox = selectAllInboxes(store.getState()).find(({ id }) => id === inboxId);
    return lineProvider(inbox, line) === expectedProvider;
  };
  if (!isKnown()) await reloadInboxes(store.dispatch);
  if (!isKnown()) return { kind: 'unavailable' };
  if (expectedProvider === 'meta') return { kind: 'meta' };
  ArqosCallService.forgetMissingConverter(inboxId, accountId, line);
  const hasConverter = await ensureConverter(store, { inboxId, accountId, line });
  return hasConverter ? { kind: 'wzz', inboxId } : { kind: 'unavailable' };
};

/**
 * How the audio of a call to this conversation travels. Never rejects. In an account whose inboxes
 * are loaded, none of them wzz, the answer for the primary line is immediate and nothing is
 * requested.
 */
export const outboundMedia = (
  params: StartArqosCallParams,
  store: Store,
): OutboundMedia | Promise<OutboundMedia> => {
  if (params.expectedProvider) return decideOfferedMedia(params, store);
  if (selectAllInboxes(store.getState()).length) return decideMedia(params, store);
  return store.dispatch(inboxActions.fetchInboxes()).then(() => decideMedia(params, store));
};

type WzzOfferOptions = {
  /** The line of the call; absent: the primary. */
  line?: CallLine;
  /** Checked before the microphone opens. */
  isCancelled?: () => boolean;
  /** Tells which engine session belongs to the call, as soon as there is one. */
  ownMedia?: (session: number) => void;
};

/**
 * The offer for the server's converter. Rejects when the converter cannot be reached, so that the
 * contact is not called.
 */
export const createWzzOffer = async (
  inboxId: number,
  accountId: number,
  { line, isCancelled, ownMedia }: WzzOfferOptions = {},
): Promise<string> => {
  // `rtc_offer` cannot go without it, and by then the contact's phone would ring.
  await getSubscriptionDeviceId();
  const config = await lineRtcConfig({ inboxId, accountId, line });
  if (!config.enabled) throw new Error('The inbox has no converter');
  if (isCancelled?.()) throw new Error('The call was given up');
  const offering = callEngine.whatsapp.createOffer(config.iceServers, wzzOfferOptions());
  ownMedia?.(callEngine.session());
  return offering;
};
