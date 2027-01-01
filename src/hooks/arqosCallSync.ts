import { AppState, AppStateStatus } from 'react-native';

import type { AppDispatch, RootState } from '@/store';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import { wzzLines } from '@/services/voice/arqos/arqosCallMapping';
import { selectHasArqosCalling, selectHasRingingArqosCall } from '@/store/call/arqosCallSelectors';
import { arqosCallSync } from '@/store/call/arqosCallSync';
import { probeConverters } from '@/store/call/arqosConverter';
import { selectHasConverter } from '@/store/call/arqosConverterSlice';
import { selectAllInboxes } from '@/store/inbox/inboxSelectors';

/** The wzz lines of all inboxes; `key` tells them apart. */
const wzzLinesOf = (inboxes: ReturnType<typeof selectAllInboxes>) =>
  inboxes.flatMap(inbox =>
    wzzLines(inbox).map(line => ({ inboxId: inbox.id, line, key: `${inbox.id}:${line}` })),
  );

type Store = {
  dispatch: AppDispatch;
  getState: () => RootState;
  subscribe: (listener: () => void) => () => void;
};

export const ARQOS_CALL_POLL_INTERVAL_MS = 3 * 1000;

/**
 * Keeps the ringing Arqos calls in step with the server: once the account's calling inboxes are
 * known, when the app comes back to the foreground, and repeatedly while a call rings. The
 * realtime connection does it on its own when it connects. Also asks which wzz lines have the
 * converter, when they become known and in the foreground. Returns the unsubscribe function.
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

  let account = selectCurrentUserAccountId(store.getState());
  // After an account switch, the store keeps the inboxes of the old account until the new ones
  // arrive. Asking about them in the new account would be of no use.
  let oldInboxes: ReturnType<typeof selectAllInboxes> | null = null;
  let probedInboxes: ReturnType<typeof selectAllInboxes> | null = null;
  let probedLines = '';
  const probe = ({ isRepeat = false } = {}) => {
    const state = store.getState();
    const inboxes = selectAllInboxes(state);
    const selected = selectCurrentUserAccountId(state);
    if (selected !== account) {
      account = selected;
      oldInboxes = inboxes;
      probedLines = '';
    }
    if (inboxes === oldInboxes) return;
    oldInboxes = null;
    // At most once for each list that arrives: a failure must not repeat on every action.
    if (inboxes === probedInboxes && !isRepeat) return;
    probedInboxes = inboxes;
    const wzz = wzzLinesOf(inboxes);
    const keys = wzz.map(({ key }) => key).join();
    const isNew = keys !== probedLines;
    probedLines = keys;
    const isUnanswered = wzz.some(
      ({ inboxId, line }) => selectHasConverter(state, inboxId, undefined, line) === undefined,
    );
    if (wzz.length && (isNew || isUnanswered || isRepeat)) probeConverters(store);
  };

  let converters: string[] = [];
  /** Whether a wzz line turned out to have the converter since the last time. */
  const hasNewConverter = (state: RootState) => {
    const known = converters;
    converters = wzzLinesOf(selectAllInboxes(state))
      .filter(({ inboxId, line }) => selectHasConverter(state, inboxId, undefined, line))
      .map(({ key }) => key);
    return converters.some(key => !known.includes(key));
  };

  const update = () => {
    probe();
    const state = store.getState();
    const accountId = selectHasArqosCalling(state)
      ? (selectCurrentUserAccountId(state) ?? null)
      : null;
    const isSyncDue = hasNewConverter(state) || accountId !== syncedAccountId;
    syncedAccountId = accountId;
    if (!selectHasRingingArqosCall(state)) stopPolling();
    else if (!poll) poll = setInterval(pollPending, ARQOS_CALL_POLL_INTERVAL_MS);
    if (isSyncDue && accountId) sync();
  };

  update();
  const unsubscribe = store.subscribe(update);
  const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
    if (status !== 'active') return;
    sync();
    probe({ isRepeat: true });
  });
  return () => {
    unsubscribe();
    subscription.remove();
    stopPolling();
  };
};
