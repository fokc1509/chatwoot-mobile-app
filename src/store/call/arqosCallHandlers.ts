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
import { arqosCallEvents } from './arqosCallEvents';
import { arqosCallLookup } from './arqosCallLookup';
import {
  applyOutboundAnswer,
  applyOutboundPickup,
  applyPermissionUpdate,
} from './arqosOutboundActions';
import { endedByServer } from './arqosSystemEnd';
import { addCall, dismissCall, markCallDismissed, removeCall } from './callSlice';

type Store = {
  dispatch: AppDispatch;
  getState: () => RootState;
  subscribe: (listener: () => void) => () => void;
};

/** Applies the `whatsapp_call.*` realtime events to the call store. */
export const arqosCallHandlers = {
  // Not gated by the user's availability: the server rings an offline assignee on purpose.
  // `now` is the moment its `ring_seconds` count from.
  incoming(store: Store, event: ArqosIncomingEvent, now = Date.now()) {
    const decision = arqosCallEvents.onIncoming(store.getState(), event, now);
    callLogger.debug(`arqos incoming: ${decision.action}`, event.call_id);
    if (decision.action === 'add') {
      store.dispatch(addCall(decision.call));
      arqosCallLookup.settle(event.call_id);
    }
    if (decision.action === 'refresh') {
      const { callSid, ringExpiresAt } = decision;
      // addCall merges into the existing call, so only the deadline changes.
      store.dispatch(addCall({ callSid, callDirection: 'inbound', ringExpiresAt }));
    }
  },

  // Dismissed: the queue never rings a user twice for the same call, but the pending list may
  // still show it.
  withdrawn(store: Store, event: ArqosWithdrawnEvent) {
    const decision = arqosCallEvents.onWithdrawn(store.getState(), event);
    callLogger.debug(`arqos withdrawn: ${decision.action}`, event.call_id);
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
