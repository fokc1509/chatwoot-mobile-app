import { AppState, AppStateStatus } from 'react-native';

import type { AppDispatch, RootState } from '@/store';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import {
  selectHasArqosMetaInbox,
  selectHasRingingArqosCall,
} from '@/store/call/arqosCallSelectors';
import { arqosCallSync } from '@/store/call/arqosCallSync';

type Store = {
  dispatch: AppDispatch;
  getState: () => RootState;
  subscribe: (listener: () => void) => () => void;
};

export const ARQOS_CALL_POLL_INTERVAL_MS = 3 * 1000;

/**
 * Keeps the ringing Arqos calls in step with the server: once the account's Meta inboxes are
 * known, when the app comes back to the foreground, and repeatedly while a call rings. The
 * realtime connection does it on its own when it connects. Returns the unsubscribe function.
 */
export const registerArqosCallSync = (store: Store): (() => void) => {
  const sync = () => {
    arqosCallSync.syncPending(store);
  };
  const pollPending = () => {
    arqosCallSync.syncPending(store, { isPoll: true });
  };
  let syncedAccountId: number | null = null;
  let poll: ReturnType<typeof setInterval> | null = null;
  const stopPolling = () => {
    if (poll) clearInterval(poll);
    poll = null;
  };

  const update = () => {
    const state = store.getState();
    const accountId = selectHasArqosMetaInbox(state)
      ? (selectCurrentUserAccountId(state) ?? null)
      : null;
    const accountChanged = accountId !== syncedAccountId;
    syncedAccountId = accountId;
    if (!selectHasRingingArqosCall(state)) stopPolling();
    else if (!poll) poll = setInterval(pollPending, ARQOS_CALL_POLL_INTERVAL_MS);
    if (accountChanged && accountId) sync();
  };

  update();
  const unsubscribe = store.subscribe(update);
  const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
    if (status === 'active') sync();
  });
  return () => {
    unsubscribe();
    subscription.remove();
    stopPolling();
  };
};
