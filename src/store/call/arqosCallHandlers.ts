import type {
  ArqosAnswerEvent,
  ArqosIncomingEvent,
  ArqosPermissionUpdateEvent,
  ArqosPickupEvent,
  ArqosTerminatedEvent,
  ArqosWithdrawnEvent,
} from '@/services/voice/arqos/arqosCallTypes';
import { callLogger } from '@/services/voice/callLogger';
import { systemEndReason } from '@/services/voice/systemCall';
import i18n from '@/i18n';
import type { AppDispatch, RootState } from '@/store';
import { showToast } from '@/utils/toastUtils';

import { findOutboundCall, stopConnecting } from './arqosCallActions';
import { arqosCallEvents, type ArqosIncomingDecision } from './arqosCallEvents';
import { arqosCallLookup } from './arqosCallLookup';
import { selectArqosSession } from './arqosCallSelectors';
import { ensureConverter } from './arqosConverter';
import {
  applyOutboundAnswer,
  applyOutboundPickup,
  applyPermissionUpdate,
} from './arqosOutboundActions';
import { endedByServer } from './arqosSystemEnd';
import { selectCalls } from './callSelectors';
import { addCall, dismissCall, markCallDismissed, removeCall } from './callSlice';

type Store = {
  dispatch: AppDispatch;
  getState: () => RootState;
  subscribe: (listener: () => void) => () => void;
};

const isInStore = (store: Store, callSid: string) =>
  selectCalls(store.getState()).some(call => call.callSid === callSid);

const applyIncoming = (store: Store, decision: ArqosIncomingDecision) => {
  if (decision.action === 'add') {
    store.dispatch(addCall(decision.call));
    arqosCallLookup.settle(decision.call.callSid);
  }
  if (decision.action === 'refresh') {
    const { callSid, ringExpiresAt } = decision;
    // addCall merges into the existing call, so only the deadline changes.
    store.dispatch(addCall({ callSid, callDirection: 'inbound', ringExpiresAt }));
  }
};

type Arrival = { event: ArqosIncomingEvent; now: number; wasInStore: boolean };
// Calls held back until the server tells whether their line has the converter; the latest event
// of each one counts. `wasInStore`: the phone reported it, before or during the request.
const heldBack = new Map<string, Arrival>();
const heldBackKey = (state: RootState, callSid: string) =>
  `${selectArqosSession(state)}:${callSid}`;

const ringIfConverter = async (store: Store, event: ArqosIncomingEvent, now: number) => {
  const { call_id: callSid, inbox_id: inboxId, account_id: accountId, line } = event;
  const key = heldBackKey(store.getState(), callSid);
  const held = heldBack.get(key);
  if (held) {
    // A pending list may be older than the event.
    if (now >= held.now) Object.assign(held, { event, now });
    return;
  }
  const entry: Arrival = { event, now, wasInStore: isInStore(store, callSid) };
  heldBack.set(key, entry);
  const unsubscribe = store.subscribe(() => {
    entry.wasInStore ||= isInStore(store, callSid);
  });
  await ensureConverter(store, { inboxId, accountId, line });
  unsubscribe();
  heldBack.delete(key);
  // Another user or account now.
  if (heldBackKey(store.getState(), callSid) !== key) return;
  // Over since the phone reported it, such as when the sync dropped it.
  if (entry.wasInStore && !isInStore(store, callSid)) return;
  if (entry.now + (entry.event.ring_seconds ?? 0) * 1000 <= Date.now()) return;
  const decision = arqosCallEvents.onIncoming(store.getState(), entry.event, entry.now);
  callLogger.debug(`arqos incoming, converter asked: ${decision.action}`, callSid);
  applyIncoming(store, decision);
};

/** Applies the `whatsapp_call.*` realtime events to the call store. */
export const arqosCallHandlers = {
  // Not gated by the user's availability: the server rings an offline assignee on purpose.
  // `now` is the moment its `ring_seconds` count from.
  incoming(store: Store, event: ArqosIncomingEvent, now = Date.now()) {
    const decision = arqosCallEvents.onIncoming(store.getState(), event, now);
    callLogger.debug(`arqos incoming: ${decision.action}`, event.call_id);
    if (decision.action === 'check-converter') ringIfConverter(store, event, now);
    else applyIncoming(store, decision);
  },

  // Dismissed: the queue never rings a user twice for the same call, but the pending list may
  // still show it.
  withdrawn(store: Store, event: ArqosWithdrawnEvent) {
    const decision = arqosCallEvents.onWithdrawn(store.getState(), event);
    callLogger.debug(`arqos withdrawn: ${decision.action}`, event.call_id);
    const isHeldBack = heldBack.has(heldBackKey(store.getState(), event.call_id));
    if (isHeldBack && !isInStore(store, event.call_id)) {
      store.dispatch(markCallDismissed(event.call_id));
    }
    if (decision.action !== 'remove') return;
    endedByServer(store, decision.callSid, 'unanswered');
    store.dispatch(dismissCall(decision.callSid));
  },

  /** `hangupIfLocal` cancels a pending join and releases the audio when this device owns it. */
  terminated(store: Store, event: ArqosTerminatedEvent, hangupIfLocal: (callSid: string) => void) {
    const decision = arqosCallEvents.onTerminated(store.getState(), event);
    callLogger.debug(`arqos terminated: ${decision.action}`, event.call_id);
    // A pending list fetched before the end must not ring it again.
    store.dispatch(markCallDismissed(event.call_id));
    if (decision.action === 'ignore') return;
    const { callSid } = decision;
    endedByServer(store, callSid, systemEndReason(store, callSid, event.status));
    stopConnecting(callSid);
    if (findOutboundCall(store.getState(), callSid)?.isActive === false) {
      showToast({ message: i18n.t('CONVERSATION.CALLS.ARQOS.ENDED') });
    }
    if (decision.action === 'end-local') hangupIfLocal(callSid);
    store.dispatch(removeCall(callSid));
    arqosCallLookup.settle(callSid);
  },

  answer(store: Store, event: ArqosAnswerEvent) {
    applyOutboundAnswer(store, event);
  },

  accepted(store: Store, event: ArqosPickupEvent) {
    applyOutboundPickup(store, event);
  },

  // The screen already shows the call as ringing.
  ringing(event: ArqosPickupEvent) {
    callLogger.debug('arqos ringing', event.call_id);
  },

  permissionUpdate(store: Store, event: ArqosPermissionUpdateEvent) {
    applyPermissionUpdate(store, event);
  },
};
