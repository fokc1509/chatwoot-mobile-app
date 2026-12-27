import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { TrueSheet } from '@lodev09/react-native-true-sheet';
import { useStore } from 'react-redux';

import type { RootState } from '@/store';
import { selectCurrentUserAccountId, selectUserId } from '@/store/auth/authSelectors';
import { canChoose, type ChoiceSession } from '@/store/call/arqosChoiceGuard';
import {
  subscribeToCallChoices,
  type CallChoice,
  type CallChoiceRequest,
} from '@/utils/callChoiceEvents';

import { CallChoiceDialog } from './components/CallChoiceDialog';

/** Longest wait for the modal's onDismiss (its fade takes well under this). */
const DISMISS_TIMEOUT_MS = 1000;
/** Longest wait for the box to be on the screen, with the sheets it closes first. */
const APPEAR_TIMEOUT_MS = 2000;

type Shown = {
  request: CallChoiceRequest;
  session: ChoiceSession;
  // The open sheets are closed, so the box may open.
  isReady?: boolean;
  hasAppeared?: boolean;
  // Tapped, with its work running.
  busyChoice?: CallChoice;
  // The answer, from when the box starts to close.
  choice?: CallChoice;
};

/** Shows the boxes of `askCallChoice` over the logged-in screens, one at a time. */
export const CallChoiceHost = () => {
  const store = useStore<RootState>();
  const [shown, setShown] = useState<Shown | null>(null);
  const { request, isReady, hasAppeared, busyChoice, choice } = shown ?? {};

  useEffect(
    () =>
      subscribeToCallChoices(next => {
        const state = store.getState();
        const session = {
          userId: selectUserId(state),
          accountId: selectCurrentUserAccountId(state),
        };
        if (canChoose(state, session)) setShown({ request: next, session });
        else next.settle('unavailable');
      }),
    [store],
  );

  const update = useCallback(
    (change: Partial<Omit<Shown, 'request' | 'session'>>) =>
      setShown(current =>
        current && current.request === request ? { ...current, ...change } : current,
      ),
    [request],
  );

  // iOS refuses a modal while another controller is presented.
  useEffect(() => {
    if (!request) return;
    const open = () => update({ isReady: true });
    TrueSheet.dismissAll().then(open, open);
  }, [request, update]);

  // It may be refused all the same, and then nothing would ever answer.
  useEffect(() => {
    if (!request || hasAppeared || busyChoice || choice) return undefined;
    const timer = setTimeout(() => update({ choice: 'unavailable' }), APPEAR_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [busyChoice, choice, hasAppeared, request, update]);

  // Until the box is gone, also over an answer already given: nothing may follow from it then.
  useEffect(() => {
    if (!shown || shown.choice === 'cancel') return undefined;
    const check = () => {
      if (!canChoose(store.getState(), shown.session)) update({ choice: 'cancel' });
    };
    // It may have changed before this effect ran.
    check();
    const unsubscribe = store.subscribe(check);
    const subscription = AppState.addEventListener('change', check);
    return () => {
      unsubscribe();
      subscription.remove();
    };
  }, [shown, store, update]);

  // Only the first tap counts.
  const choose = useCallback((tapped: CallChoice) => {
    setShown(current => {
      if (!current || current.busyChoice || current.choice) return current;
      return current.request.work?.[tapped]
        ? { ...current, busyChoice: tapped }
        : { ...current, choice: tapped };
    });
  }, []);

  useEffect(() => {
    const work = busyChoice && request?.work?.[busyChoice];
    if (!work) return;
    // An interruption may have answered meanwhile. Who asked deals with a failure.
    const finish = () =>
      setShown(current =>
        current?.request === request && !current.choice
          ? { ...current, choice: busyChoice }
          : current,
      );
    work().then(finish, finish);
  }, [busyChoice, request]);

  const settle = useCallback(() => {
    if (!shown?.choice) return;
    const isFree = canChoose(store.getState(), shown.session);
    shown.request.settle(isFree ? shown.choice : 'cancel');
    // The next box gets a modal of its own: one that iOS refused could not be used again.
    setShown(current => (current?.request === shown.request ? null : current));
  }, [shown, store]);

  // iOS drops a modal presented while another is still closing, so there the choice waits for
  // onDismiss (an event Android does not have, nor need), but not forever.
  useEffect(() => {
    if (!choice) return undefined;
    const isUnseen = (choice === 'cancel' || choice === 'unavailable') && !hasAppeared;
    if (Platform.OS !== 'ios' || isUnseen) {
      settle();
      return undefined;
    }
    const timer = setTimeout(settle, DISMISS_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [choice, hasAppeared, settle]);

  if (!request || !isReady) return null;
  return (
    <CallChoiceDialog
      key={request.id}
      visible={!choice}
      box={request.box}
      lead={request.lead}
      busyChoice={busyChoice}
      onChoose={choose}
      onShow={() => update({ hasAppeared: true })}
      onDismiss={settle}
    />
  );
};
