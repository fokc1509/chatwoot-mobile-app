import { VOICE_CALL_PROVIDERS } from '@/constants';
import i18n from '@/i18n';
import {
  hasAnyArqosCalling,
  hasAnyWzzLine,
  inboxLines,
  lineProvider,
} from '@/services/voice/arqos/arqosCallMapping';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import { callLogger } from '@/services/voice/callLogger';
import { endRingingNativeCall, endSystemCall } from '@/services/voice/chatwootCalls';
import { cancelJoin, trackActionDrain } from '@/services/voice/pendingJoins';
import type { AppDispatch, RootState } from '@/store';
import { selectCurrentUserAccountId, selectUserId } from '@/store/auth/authSelectors';
import { selectAllInboxes } from '@/store/inbox/inboxSelectors';
import { getHttpStatus } from '@/utils/httpUtils';
import { showToast } from '@/utils/toastUtils';

import {
  arqosCallActions,
  endIfClaimed,
  findOutboundCall,
  passQuietly,
  requestQuietly,
} from './arqosCallActions';
import { isArqosPlaceholder } from './arqosCallEvents';
import { arqosCallLookup, type ArqosLookupResult } from './arqosCallLookup';
import { isInSelectedAccount } from './arqosCallSelectors';
import { endedSystemCalls } from './arqosEndedSystemCalls';
import { isOutboundOpen, outboundEnd } from './arqosOutboundEnd';
import { findClaim } from './arqosWzzInbound';
import { selectCalls, selectDismissedCallSids } from './callSelectors';
import { addCall, markCallDismissed, setSystemUuid } from './callSlice';
import type { CallerSnapshot, LiveCall } from './callTypes';

type Store = { dispatch: AppDispatch; getState: () => RootState };

/** What the native side knows of a call: a CallKit call or event, or an Android push or action. */
export type SystemReportedCall = {
  callSid: string;
  uuid?: string;
  callId?: number;
  provider?: string;
  inboxId?: number;
  accountId?: number;
  backend?: string;
  ringSeconds?: number;
  conversationDisplayId?: number;
  outgoing?: boolean;
  answered?: boolean;
  caller?: CallerSnapshot | null;
  callerName?: string;
  displayName?: string;
  handle?: string;
};

// The server's usual turn, for a push that does not say.
const DEFAULT_RING_SECONDS = 15;

const callerOf = ({ caller, callerName, displayName, handle }: SystemReportedCall) =>
  caller ?? (displayName ? { name: callerName ?? displayName, phone: handle } : undefined);

/**
 * The Arqos server controls the call. Without the push's mark (an older build, or a call that
 * JavaScript itself reported), it is a WhatsApp call without upstream's numeric id, in an account
 * with Arqos calling, whether or not the app can take part in its calls.
 */
export const isArqosSystemCall = (state: RootState, system: SystemReportedCall): boolean => {
  if (system.backend === 'arqos' || outboundEnd.isPlacedHere(system.callSid)) return true;
  if (system.callId) return false;
  if (system.provider !== VOICE_CALL_PROVIDERS.WHATSAPP) return false;
  // Upstream's own events may have given the call its id.
  if (selectCalls(state).some(call => call.callSid === system.callSid && call.callId)) return false;
  // The store only has the inboxes of the selected account.
  const selected = Number(selectCurrentUserAccountId(state));
  if (system.accountId != null && Number(system.accountId) !== selected) return false;
  const inboxes = selectAllInboxes(state);
  const inbox = inboxes.find(entry => entry.id === system.inboxId);
  return inbox ? hasAnyArqosCalling(inbox) : inboxes.some(hasAnyArqosCalling);
};

const inboxOf = (state: RootState, { inboxId }: SystemReportedCall) =>
  selectAllInboxes(state).find(inbox => inbox.id === inboxId);

/** How the audio of a call travels, if the store still has it; the system does not tell. */
const knownProvider = (state: RootState, { callSid }: SystemReportedCall) => {
  const call = selectCalls(state).find(entry => entry.callSid === callSid);
  if (call?.media === 'wzz') return 'wzz';
  return call?.sdpOffer ? 'meta' : undefined;
};

const DIRECTION_TRIES = 3;
const DIRECTION_INTERVAL_MS = 3_000;
// A logout waits for it all; offline, the requests alone would take much longer.
const CLOSE_LOST_LIMIT_MS = 20_000;

const findAndCloseLostWzzCall = async (
  system: SystemReportedCall,
  getState: () => RootState,
  mayBeMeta: boolean,
  isLate: () => boolean,
) => {
  const { callSid, inboxId, accountId, conversationDisplayId } = system;
  const userId = selectUserId(getState());
  if (!conversationDisplayId || !userId) return;
  const target = { callSid, inboxId, accountId, conversationDisplayId };
  const isStopped = () => isLate() || selectUserId(getState()) !== userId;
  for (let attempt = 1; attempt <= DIRECTION_TRIES; attempt += 1) {
    /* eslint-disable no-await-in-loop */
    if (attempt > 1) await new Promise(resolve => setTimeout(resolve, DIRECTION_INTERVAL_MS));
    if (isStopped()) return;
    try {
      const state = await ArqosCallService.callState(conversationDisplayId, accountId);
      if (isStopped()) return;
      if (state.call_sid !== callSid || Number(state.call_agent_id) !== userId) return;
      if (state.call_direction === 'outbound') {
        if (isOutboundOpen(state)) await outboundEnd.terminate(target, getState);
        return;
      }
      const call: LiveCall = {
        ...target,
        callDirection: 'inbound',
        isActive: false,
        addedAt: Date.now(),
      };
      const claim = await findClaim(call, getState);
      callLogger.debug(`arqos unadopted wzz: ${claim}`, callSid);
      if (isStopped()) return;
      // The server never records a device for a Meta call.
      const isOurs = claim === 'claimed' || (claim === 'unnamed' && mayBeMeta);
      if (isOurs) await requestQuietly('terminate', target);
      if (claim === 'ringing') await requestQuietly('pass', target);
      return;
    } catch (error) {
      callLogger.debug(`arqos unadopted wzz: failed (${getHttpStatus(error)})`, callSid);
    }
    /* eslint-enable no-await-in-loop */
  }
};

/**
 * Closes a ZuckZap call that the user hung up after the app lost it. Ends it only if this device
 * answered it, and passes it on if it still rings. Android does not say who made the call, and one
 * made by the user must never be passed on, so nothing is sent until that is known. Gives up after
 * `CLOSE_LOST_LIMIT_MS`. With `mayBeMeta`, the call may be one of the inbox's Meta line instead.
 */
const closeLostWzzCall = (
  system: SystemReportedCall,
  getState: () => RootState,
  mayBeMeta: boolean,
) => {
  let isLate = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<void>(resolve => {
    timer = setTimeout(() => {
      isLate = true;
      resolve();
    }, CLOSE_LOST_LIMIT_MS);
  });
  const closing = findAndCloseLostWzzCall(system, getState, mayBeMeta, () => isLate);
  return Promise.race([closing, limit]).finally(() => clearTimeout(timer));
};

/** What the native side must know to recognize an Arqos call later; nothing for any other call. */
export const arqosNativeFields = (call: LiveCall) =>
  call.backend === 'arqos'
    ? {
        backend: call.backend,
        conversationDisplayId: call.conversationDisplayId,
        ringSeconds: call.ringExpiresAt
          ? Math.max(1, Math.ceil((call.ringExpiresAt - Date.now()) / 1000))
          : undefined,
      }
    : {};

/** Arqos calls that the phone reported before the app knew them. */
export const arqosSystemCall = {
  /**
   * Puts the call in the store, still without its offer, and completes it from the pending list.
   * Joining it waits for that. Rejects when the server could not be asked; the call then rings
   * on and the regular sync or the tap on Answer asks again.
   */
  async adopt(store: Store, system: SystemReportedCall): Promise<ArqosLookupResult> {
    const { callSid, uuid } = system;
    if (system.outgoing) {
      const placed = findOutboundCall(store.getState(), callSid);
      if (placed) {
        if (uuid && !placed.systemUuid)
          store.dispatch(setSystemUuid({ callSid, systemUuid: uuid }));
        return 'ready';
      }
      // JavaScript restarted, which lost the audio of a call the user had made.
      if (uuid) endSystemCall(uuid, 'failed');
      await arqosSystemCall.closeUnadopted(store, system);
      return 'gone';
    }
    if (endedSystemCalls.has(uuid)) {
      callLogger.debug('arqos adopt: ended here', callSid);
      return 'gone';
    }
    if (selectDismissedCallSids(store.getState()).includes(callSid)) {
      callLogger.debug('arqos adopt: already over', callSid);
      if (uuid) endSystemCall(uuid, system.answered ? 'answered_elsewhere' : 'unanswered');
      else endRingingNativeCall(callSid);
      if (system.answered) showToast({ message: i18n.t('CONVERSATION.CALLS.ARQOS.GONE') });
      return 'gone';
    }
    const find = () => selectCalls(store.getState()).find(call => call.callSid === callSid);
    const known = find();
    if (known?.backend !== 'arqos') {
      const { ringSeconds } = system;
      const seconds = ringSeconds && ringSeconds > 0 ? ringSeconds : DEFAULT_RING_SECONDS;
      callLogger.debug('arqos adopt: added', callSid);
      store.dispatch(
        addCall({
          callSid,
          backend: 'arqos',
          provider: VOICE_CALL_PROVIDERS.WHATSAPP,
          callDirection: 'inbound',
          inboxId: system.inboxId,
          accountId: system.accountId,
          conversationDisplayId: system.conversationDisplayId,
          caller: callerOf(system),
          systemUuid: uuid,
          ringExpiresAt: Date.now() + seconds * 1000,
        }),
      );
    } else if (uuid && !known.systemUuid) {
      store.dispatch(setSystemUuid({ callSid, systemUuid: uuid }));
    }
    const call = find();
    // It rings, and can be passed on, but this account cannot answer it.
    if (!call || !isInSelectedAccount(store.getState(), call)) return 'gone';
    return arqosCallLookup.complete(store, callSid);
  },

  /** Declines a call that still has no offer, without waiting for it. False for any other call. */
  declineWaiting(store: Store, call: LiveCall): boolean {
    if (!isArqosPlaceholder(call)) return false;
    cancelJoin(call.callSid);
    store.dispatch(arqosCallActions.pass(call.callSid));
    return true;
  },

  /** The user declined, or hung up, a call that is not in the store. */
  async closeUnadopted(store: Store, system: SystemReportedCall): Promise<void> {
    // Android may queue the end of a call that is still here.
    if (findOutboundCall(store.getState(), system.callSid)) {
      await store.dispatch(arqosCallActions.end(system.callSid));
      return;
    }
    store.dispatch(markCallDismissed(system.callSid));
    callLogger.debug(`arqos unadopted: ${system.answered ? 'ended' : 'declined'}`, system.callSid);
    // The user made it, so it is theirs at any stage.
    if (system.outgoing || outboundEnd.isPlacedHere(system.callSid)) {
      const { callSid, inboxId, accountId, conversationDisplayId } = system;
      await outboundEnd.terminate(
        { callSid, inboxId, accountId, conversationDisplayId },
        store.getState,
      );
      return;
    }
    if (system.answered) {
      const inbox = inboxOf(store.getState(), system);
      const provider = knownProvider(store.getState(), system);
      if (provider ? provider === 'wzz' : hasAnyWzzLine(inbox)) {
        const mayBeMeta =
          !provider && inboxLines(inbox).some(line => lineProvider(inbox, line) === 'meta');
        // Not awaited: Android's next action would wait.
        trackActionDrain(closeLostWzzCall(system, store.getState, mayBeMeta));
        return;
      }
      // Without a wzz line, any line of the inbox is Meta's.
      const mayBeWzz = !provider && !hasAnyArqosCalling(inbox);
      await endIfClaimed(system, store.getState, { mayBeWzz });
      return;
    }
    // Android's Telecom does not know of a decline made on the notification.
    endRingingNativeCall(system.callSid);
    await passQuietly(system);
  },
};
