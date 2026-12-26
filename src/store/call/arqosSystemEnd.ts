import { Platform } from 'react-native';

import i18n from '@/i18n';
import {
  addCallKitActionListener,
  endSystemCall,
  type SystemCallEndReason,
} from '@/services/voice/chatwootCalls';
import { pendingJoin } from '@/services/voice/pendingJoins';
import { systemCall } from '@/services/voice/systemCall';
import type { AppDispatch, RootState } from '@/store';
import { showToast } from '@/utils/toastUtils';

import { isArqosCallRinging } from './arqosCallSelectors';
import { selectCalls } from './callSelectors';
import type { LiveCall } from './callTypes';

type Store = {
  dispatch: AppDispatch;
  getState: () => RootState;
  subscribe: (listener: () => void) => () => void;
};

const CANCEL_PUSH_WAIT_MS = 1_500;

// By system uuid; the value stops the wait.
const waits = new Map<string, () => void>();

/** The call left the app, but its end on the iPhone still waits for the cancel push. */
export const isWaitingForCancelPush = (call: LiveCall) =>
  !!call.systemUuid && waits.has(call.systemUuid);

const waitForCancelPush = (
  store: Store,
  callSid: string,
  uuid: string,
  reason: SystemCallEndReason,
) => {
  const sidsBefore = new Set(selectCalls(store.getState()).map(call => call.callSid));
  let hasLeft = false;
  const stop = () => {
    waits.delete(uuid);
    clearTimeout(timer);
    unsubscribe();
    listener.remove();
  };
  const endNow = (endReason: SystemCallEndReason) => {
    stop();
    endSystemCall(uuid, endReason);
  };

  waits.get(uuid)?.();
  waits.set(uuid, stop);
  const timer = setTimeout(() => endNow(reason), CANCEL_PUSH_WAIT_MS);
  const unsubscribe = store.subscribe(() => {
    if (!waits.has(uuid)) return;
    const calls = selectCalls(store.getState());
    const isPresent = calls.some(call => call.callSid === callSid);
    // The server gave the call back: it goes on ringing under the same uuid.
    if (isPresent && hasLeft) stop();
    // Another call starts to ring: the phone must not show both.
    else if (calls.some(call => !sidsBefore.has(call.callSid))) endNow(reason);
    hasLeft = !isPresent;
  });
  const listener = addCallKitActionListener(event => {
    if (event.type === 'reset') {
      stop();
      return;
    }
    if (event.uuid !== uuid) return;
    if (event.type === 'end' || event.type === 'ended') stop();
    if (event.type === 'answer') {
      endNow('answered_elsewhere');
      showToast({ message: i18n.t('CONVERSATION.CALLS.ARQOS.GONE') });
    }
  });
};

/**
 * Ends on the system screen a call that the server ended; call it before the call leaves the
 * store. The server also sends a cancel push to the iPhone. If the call is already over there, iOS
 * makes the app report a new one just to end it, which flashes on the screen and adds an entry to
 * Recents. So a call that only rings stays on the system screen for a moment, for the push to end.
 */
export const endedByServer = (store: Store, callSid: string, reason: SystemCallEndReason) => {
  const state = store.getState();
  const call = selectCalls(state).find(entry => entry.callSid === callSid);
  const canWait =
    Platform.OS === 'ios' &&
    !!call &&
    isArqosCallRinging(state, call) &&
    // An answer that waits for another one to finish.
    !pendingJoin(callSid);
  if (canWait && call.systemUuid) waitForCancelPush(store, callSid, call.systemUuid, reason);
  else systemCall.endedBySid(store, callSid, reason);
};
