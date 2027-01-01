import { NavigationContainerRefContext } from '@react-navigation/native';
import { useCallback, useContext, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { LAST_ACTIVE_TIMESTAMP_THRESHOLD } from '@/constants';
import { useAppDispatch, useAppSelector } from '@/hooks';
import type { AppDispatch, RootState } from '@/store';
import { interfaceKey, selectNovaInterface } from '@/store/arqos-interface/arqosInterfaceSelectors';
import { keepAssignableAgents } from '@/store/assignable-agent/assignableAgentSlice';
import { selectCalls } from '@/store/call/callSelectors';
import { keepContacts } from '@/store/contact/contactSlice';
import {
  selectAllConversations,
  selectConversationById,
} from '@/store/conversation/conversationSelectors';
import { keepConversations } from '@/store/conversation/conversationSlice';
import { isOnServer } from '@/store/conversation/messageHistory';
import type { Message } from '@/types';
import { hasOneDayPassed } from '@/utils/dateTimeUtils';

/**
 * Conversations held before the cache is emptied with the app in front. Each takes a few KB, and
 * Android cannot read back an entry above about 2 MB.
 */
export const CACHE_LIMIT = 100;

interface OpenRoutes {
  routes: { params?: object; state?: unknown }[];
}
type OpenParams = { conversationId?: number | string; contactId?: number | string };

/** What every screen still on the stack was opened with, the ones inside others included. */
const openParams = (state: OpenRoutes | undefined): OpenParams[] =>
  (state?.routes ?? []).flatMap(route => [
    (route.params ?? {}) as OpenParams,
    ...openParams(route.state as OpenRoutes | undefined),
  ]);

const ids = (values: unknown[]): number[] => [...new Set(values.map(Number).filter(Boolean))];

const inPane = new Set<{ id: number }>();

/** Beside the list, on a tablet: the route of that chat does not follow the conversation it shows. */
export const useConversationInPane = (id: number | null | undefined): void => {
  useEffect(() => {
    if (!id) return;
    const shown = { id };
    inPane.add(shown);
    return () => void inPane.delete(shown);
  }, [id]);
};

/** Only the phone has it. After one day it can no longer be retried, and one cut short never ends. */
const isWaitingToBeSent = (message: Message): boolean =>
  !isOnServer(message) && !hasOneDayPassed(message.createdAt);

const keepOnlyOpen =
  (open: OpenParams[], keepUnsent: boolean) =>
  (dispatch: AppDispatch, getState: () => RootState) => {
    const state = getState();
    const unsent = keepUnsent
      ? selectAllConversations(state).filter(({ messages }) => messages?.some(isWaitingToBeSent))
      : [];
    const conversationIds = ids([
      ...open.map(({ conversationId }) => conversationId),
      ...[...inPane].map(({ id }) => id),
      // An Arqos call has the number of the conversation in the second.
      ...selectCalls(state).flatMap(call => [call.conversationId, call.conversationDisplayId]),
      ...unsent.map(({ id }) => id),
    ]);
    const conversations = conversationIds.map(id => selectConversationById(state, id));
    const contactIds = [
      ...open.map(({ contactId }) => contactId),
      ...conversations.map(conversation => conversation?.meta?.sender?.id),
    ];
    dispatch(keepConversations(conversationIds));
    dispatch(keepContacts(ids(contactIds)));
    dispatch(keepAssignableAgents(ids(conversations.map(conversation => conversation?.inboxId))));
  };

/**
 * The socket brings every conversation of the inbox, and the phone saves them. The old interface
 * empties them in its list, which the new one does not have: here it is done on launch, on return
 * after a while and when they are too many, except for what open screens and calls use and,
 * for one day, for messages that were not sent.
 */
export const useConversationCache = (): void => {
  const dispatch = useAppDispatch();
  const navigation = useContext(NavigationContainerRefContext);
  const key = useAppSelector(interfaceKey);
  const novaInterface = useAppSelector(selectNovaInterface);
  const full = useAppSelector(
    state => novaInterface && state.conversations.ids.length > CACHE_LIMIT,
  );

  // An SSO link can replace the user without a logout, and the messages not sent are of the previous
  // one. Noted in either interface, before the effects below: the access of the new user may take long.
  const owner = useRef<string | null>(null);
  const ownerChanged = useRef(false);
  useEffect(() => {
    if (key === null) return;
    if (owner.current !== null && owner.current !== key) ownerChanged.current = true;
    owner.current = key;
  }, [key]);

  const empty = useCallback(() => {
    const open = openParams(navigation?.getRootState() as OpenRoutes | undefined);
    dispatch(keepOnlyOpen(open, !ownerChanged.current));
    ownerChanged.current = false;
  }, [dispatch, navigation]);

  useEffect(() => {
    if (!novaInterface) return;
    empty();
    let leftAt = AppState.currentState === 'active' ? null : Date.now();
    const subscription = AppState.addEventListener('change', status => {
      if (status !== 'active') {
        leftAt ??= Date.now();
        return;
      }
      const away = leftAt === null ? 0 : Date.now() - leftAt;
      leftAt = null;
      // Below zero the clock was set back, and how long it was is not known.
      if (away < 0 || away > LAST_ACTIVE_TIMESTAMP_THRESHOLD) empty();
    });
    return () => subscription.remove();
  }, [key, novaInterface, empty]);

  useEffect(() => {
    if (full) empty();
  }, [full, empty]);
};
