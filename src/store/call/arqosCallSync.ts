import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosPendingCall } from '@/services/voice/arqos/arqosCallTypes';
import { callLogger } from '@/services/voice/callLogger';
import type { AppDispatch, RootState } from '@/store';
import { selectCurrentUserAccountId, selectUserId } from '@/store/auth/authSelectors';
import { getHttpStatus } from '@/utils/httpUtils';

import { arqosCallEvents } from './arqosCallEvents';
import { arqosCallHandlers } from './arqosCallHandlers';
import {
  isArqosCallRinging,
  isInSelectedAccount,
  selectHasArqosMetaInbox,
} from './arqosCallSelectors';
import { selectCalls } from './callSelectors';

type Store = {
  dispatch: AppDispatch;
  getState: () => RootState;
  subscribe: (listener: () => void) => () => void;
};

// The server may list a call slightly after the socket delivered it.
const MIN_AGE_TO_REMOVE_MS = 2_000;

/**
 * What the list of calls ringing for this user changes in the store. `now` is when the list
 * was requested: a call that arrived after that may be missing from it.
 */
export const reconcileArqosPending = (
  state: RootState,
  pending: ArqosPendingCall[],
  now: number,
): { add: ArqosPendingCall[]; remove: string[] } => {
  const listed = new Set(pending.map(item => item.call_id));
  return {
    add: pending.filter(item => arqosCallEvents.onIncoming(state, item, now).action === 'add'),
    remove: selectCalls(state)
      .filter(
        call =>
          isArqosCallRinging(state, call) &&
          isInSelectedAccount(state, call) &&
          !listed.has(call.callSid) &&
          now - call.addedAt >= MIN_AGE_TO_REMOVE_MS,
      )
      .map(call => call.callSid),
  };
};

// The list belongs to one user in one account; null when signed out.
const sessionOf = (state: RootState) => {
  const userId = selectUserId(state);
  const accountId = selectCurrentUserAccountId(state);
  return userId && accountId ? `${userId}:${accountId}` : null;
};

let sessionInFlight: string | null = null;

export const arqosCallSync = {
  /**
   * Recovers calls whose events were missed: rings the ones the server lists and drops the ones
   * it no longer does, such as one answered on the user's computer. Never rejects.
   */
  async syncPending(store: Store): Promise<void> {
    const state = store.getState();
    const session = sessionOf(state);
    if (!session || session === sessionInFlight || !selectHasArqosMetaInbox(state)) return;
    const requestedAt = Date.now();
    const knownBefore = new Set(selectCalls(state).map(call => call.callSid));
    sessionInFlight = session;
    try {
      const pending = await ArqosCallService.pending();
      const current = store.getState();
      if (sessionOf(current) !== session) return;
      const { add, remove } = reconcileArqosPending(current, pending, requestedAt);
      const present = new Set(selectCalls(current).map(call => call.callSid));
      add
        // Withdrawn or expired during the request: the list is older than that.
        .filter(item => present.has(item.call_id) || !knownBefore.has(item.call_id))
        .forEach(item => arqosCallHandlers.incoming(store, item));
      selectCalls(current)
        .filter(call => remove.includes(call.callSid))
        .forEach(call =>
          arqosCallHandlers.withdrawn(store, {
            call_id: call.callSid,
            conversation_id: call.conversationDisplayId ?? 0,
            account_id: call.accountId ?? 0,
          }),
        );
    } catch (error) {
      callLogger.debug(`arqos pending: failed (${getHttpStatus(error)})`, '-');
    } finally {
      if (sessionInFlight === session) sessionInFlight = null;
    }
  },
};
