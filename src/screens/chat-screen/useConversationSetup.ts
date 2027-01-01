import { useEffect, useRef } from 'react';

import { useAppDispatch, useAppSelector } from '@/hooks';
import { assignableAgentActions } from '@/store/assignable-agent/assignableAgentActions';
import { isAttendanceInboxLoading } from '@/store/attendance/attendanceMenu';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import { conversationActions } from '@/store/conversation/conversationActions';
import {
  selectConversationById,
  selectConversationError,
  selectConversationFetching,
} from '@/store/conversation/conversationSelectors';
import { inboxActions } from '@/store/inbox/inboxActions';
import { selectInboxById } from '@/store/inbox/inboxSelectors';
import { macroActions } from '@/store/macro/macroActions';
import { metaTemplateActions } from '@/store/meta-template/metaTemplateActions';
import { notificationActions } from '@/store/notification/notificationAction';
import type { MarkAsReadPayload } from '@/store/notification/notificationTypes';
import type { PrimaryActorType } from '@/types/Notification';

type ConversationFetchParams = {
  conversationId: number;
  primaryActorId?: number;
  primaryActorType?: string;
};

/** What a screen that opens a conversation asks for, before and while it is loaded. */
export const useConversationFetch = ({
  conversationId,
  primaryActorId,
  primaryActorType,
}: ConversationFetchParams) => {
  const dispatch = useAppDispatch();

  const error = useAppSelector(state => selectConversationError(state));
  const fetching = useAppSelector(state => selectConversationFetching(state));
  const conversation = useAppSelector(state => selectConversationById(state, conversationId));
  const accountId = useAppSelector(selectCurrentUserAccountId);

  const fetchConversation = () => {
    dispatch(conversationActions.fetchConversation(conversationId));
  };

  // Refetch when the conversation or account changes, since a push can reuse this
  // screen with new params instead of remounting.
  useEffect(() => {
    if (!conversation) {
      fetchConversation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, accountId]);

  useEffect(() => {
    dispatch(macroActions.fetchMacros());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId]);

  useEffect(() => {
    if (primaryActorId && primaryActorType) {
      const payload: MarkAsReadPayload = {
        primaryActorId,
        primaryActorType: primaryActorType as PrimaryActorType,
      };
      dispatch(notificationActions.markAsRead(payload));
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primaryActorId, primaryActorType]);

  return { conversation, error, fetching, retry: fetchConversation };
};

/**
 * What the chat needs from the inbox of a loaded conversation. Call it in a component that
 * remounts when the conversation or the account changes: nothing here looks at the account.
 */
export const useConversationSetup = (conversationId: number) => {
  const dispatch = useAppDispatch();
  const conversation = useAppSelector(state => selectConversationById(state, conversationId));
  const { inboxId } = conversation || {};

  useEffect(() => {
    const inboxIds = inboxId ? [inboxId] : [];
    if (inboxIds.length > 0) {
      dispatch(assignableAgentActions.fetchAgents({ inboxIds }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inboxId]);

  // Templates (and whether this user may use them) are checked when a
  // conversation of an inbox with the feature on is opened.
  const inbox = useAppSelector(state => (inboxId ? selectInboxById(state, inboxId) : undefined));
  const templatesEnabled = !!inbox?.metaInboxConfig?.enabled;
  // Cold start from a push opens this screen without the tabs, which are what fetch the
  // inboxes: fetch them here (once per inbox) when this conversation's inbox is missing.
  // Until it arrives the status controls treat the inbox as loading (attendanceMenu).
  const inboxLoading = isAttendanceInboxLoading({ inbox });
  const requestedInboxId = useRef<number | null>(null);
  useEffect(() => {
    if (inboxId && inboxLoading && requestedInboxId.current !== inboxId) {
      requestedInboxId.current = inboxId;
      dispatch(inboxActions.fetchInboxes());
    }
  }, [dispatch, inboxId, inboxLoading]);

  useEffect(() => {
    if (inboxId && templatesEnabled) {
      dispatch(metaTemplateActions.fetchTemplates(inboxId));
    }
  }, [dispatch, inboxId, templatesEnabled]);
};
