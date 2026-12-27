import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useStore } from 'react-redux';

import type { RootState } from '@/store';
import { selectCurrentUserAccountId, selectUserId } from '@/store/auth/authSelectors';
import {
  selectHasActiveCall,
  selectHasIncomingCall,
  selectIsJoining,
  selectPlacingCall,
} from '@/store/call/callSelectors';
import {
  subscribeToCallChoices,
  type CallChoice,
  type CallChoiceRequest,
} from '@/utils/callChoiceEvents';

import { CallChoiceDialog } from './components/CallChoiceDialog';

/** Longest wait for the modal's onDismiss (its fade takes well under this). */
const DISMISS_TIMEOUT_MS = 1000;

type Shown = {
  request: CallChoiceRequest;
  userId?: number;
  accountId?: number;
  // Set from the choice on, while the box closes and after.
  choice?: CallChoice;
};

const canStay = (state: RootState, { userId, accountId }: Omit<Shown, 'request'>) =>
  // Only `inactive` is still in front, as under the notification center.
  AppState.currentState !== 'background' &&
  !!userId &&
  selectUserId(state) === userId &&
  selectCurrentUserAccountId(state) === accountId &&
  !selectHasIncomingCall(state) &&
  !selectHasActiveCall(state) &&
  !selectPlacingCall(state) &&
  !selectIsJoining(state);

/** Shows the boxes of `askCallChoice` over the logged-in screens, one at a time. */
export const CallChoiceHost = () => {
  const store = useStore<RootState>();
  const [shown, setShown] = useState<Shown | null>(null);

  // Only the first choice counts.
  const choose = useCallback((choice: CallChoice) => {
    setShown(current => (current && !current.choice ? { ...current, choice } : current));
  }, []);

  useEffect(
    () =>
      subscribeToCallChoices(request => {
        const state = store.getState();
        const session = {
          userId: selectUserId(state),
          accountId: selectCurrentUserAccountId(state),
        };
        if (canStay(state, session)) setShown({ request, ...session });
        else request.settle('cancel');
      }),
    [store],
  );

  useEffect(() => {
    if (!shown || shown.choice) return undefined;
    const check = () => {
      if (!canStay(store.getState(), shown)) choose('cancel');
    };
    // It may have changed before this effect ran.
    check();
    const unsubscribe = store.subscribe(check);
    const subscription = AppState.addEventListener('change', check);
    return () => {
      unsubscribe();
      subscription.remove();
    };
  }, [choose, shown, store]);

  const settle = useCallback(() => {
    if (shown?.choice) shown.request.settle(shown.choice);
  }, [shown]);

  // iOS drops a modal presented while another is still closing, so there the choice waits for
  // onDismiss (an event Android does not have, nor need), but not forever.
  useEffect(() => {
    if (!shown?.choice) return undefined;
    if (Platform.OS !== 'ios') {
      settle();
      return undefined;
    }
    const timer = setTimeout(settle, DISMISS_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [settle, shown]);

  // Kept after the choice: the box fades out with its texts.
  if (!shown) return null;
  return (
    <CallChoiceDialog
      visible={!shown.choice}
      box={shown.request.box}
      onChoose={choose}
      onDismiss={settle}
    />
  );
};
