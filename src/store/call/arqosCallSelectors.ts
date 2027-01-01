import { createSelector } from '@reduxjs/toolkit';

import {
  hasAnyArqosCalling,
  inboxLines,
  lineProvider,
} from '@/services/voice/arqos/arqosCallMapping';
import type { CallLine } from '@/services/voice/arqos/arqosCallTypes';
import type { RootState } from '@/store';
import { selectNovaInterface } from '@/store/arqos-interface/arqosInterfaceSelectors';
import { selectCurrentUserAccountId, selectUserId } from '@/store/auth/authSelectors';
import { selectConversationById } from '@/store/conversation/conversationSelectors';
import { selectAllInboxes } from '@/store/inbox/inboxSelectors';
import { selectLeadByDisplayId, selectLeadsAccountId } from '@/store/lead/leadSelectors';
import type { Conversation } from '@/types';
import type { Inbox } from '@/types/Inbox';

import { isBeingAnswered } from './arqosCallEvents';
import { selectHasConverter } from './arqosConverterSlice';
import { selectCalls } from './callSelectors';
import type { LiveCall } from './callTypes';

/**
 * Some inbox takes calls by configuration, through Meta or wzz, on any line. For what prepares the
 * phone to ring, which must not wait to learn of a converter; to call, use `canCallThroughInbox`.
 */
export const selectHasArqosCallingInbox = createSelector(selectAllInboxes, inboxes =>
  inboxes.some(hasAnyArqosCalling),
);

/** The app can take part in the calls of the line: Meta, or ZuckZap (`wzz`) with a converter. */
const isLineUsable = (state: RootState, inbox: Inbox | undefined, line: CallLine): boolean => {
  const provider = lineProvider(inbox, line);
  return (
    provider === 'meta' ||
    (provider === 'wzz' && selectHasConverter(state, inbox?.id, undefined, line) === true)
  );
};

/** The app can call through the inbox, which always starts with its primary line. */
export const canCallThroughInbox = (state: RootState, inbox: Inbox | undefined): boolean =>
  isLineUsable(state, inbox, 'primary');

/** Calls can arrive that the app can answer, on any line of some inbox. */
export const selectHasArqosCalling = (state: RootState): boolean =>
  selectAllInboxes(state).some(inbox =>
    inboxLines(inbox).some(line => isLineUsable(state, inbox, line)),
  );

/** An Arqos call rings for the user, who is not answering it. */
export const isArqosCallRinging = (state: RootState, call: LiveCall) =>
  call.backend === 'arqos' &&
  call.callDirection === 'inbound' &&
  !call.isActive &&
  !isBeingAnswered(state, call.callSid);

export const selectHasRingingArqosCall = (state: RootState) =>
  selectCalls(state).some(call => isArqosCallRinging(state, call));

/** The user and the account that calls and lists belong to; null when signed out. */
export const selectArqosSession = (state: RootState): string | null => {
  const userId = selectUserId(state);
  const accountId = selectCurrentUserAccountId(state);
  return userId && accountId ? `${userId}:${accountId}` : null;
};

/** Without an account, the call belongs to the selected one. */
export const isInSelectedAccount = (state: RootState, call: LiveCall) =>
  call.accountId == null || Number(call.accountId) === Number(selectCurrentUserAccountId(state));

// Conversation numbers repeat across accounts, and the store only has the selected one.
const selectArqosConversation = (state: RootState, call: LiveCall): Conversation | undefined =>
  call.conversationDisplayId && isInSelectedAccount(state, call)
    ? selectConversationById(state, call.conversationDisplayId)
    : undefined;

/**
 * The new interface does not keep every conversation. For a call of one that is not in the store,
 * its number when the list says it is the user's own.
 */
const selectOwnLeadOfCall = (state: RootState, call: LiveCall): number | undefined => {
  if (
    !call.conversationDisplayId ||
    !isInSelectedAccount(state, call) ||
    !selectNovaInterface(state) ||
    selectLeadsAccountId(state) !== selectCurrentUserAccountId(state)
  ) {
    return undefined;
  }
  const lead = selectLeadByDisplayId(state, call.conversationDisplayId);
  return lead?.pode_abrir && !lead.em_corrida ? lead.display_id : undefined;
};

/**
 * "Decline" only for a conversation that is known to be the user's own. Any other call came
 * from the queue, where the button passes it on.
 */
export const arqosDeclineLabelKey = (
  call: LiveCall,
  conversation: Conversation | undefined,
  userId: number | undefined,
): 'CONVERSATION.CALLS.ARQOS.DECLINE' | 'CONVERSATION.CALLS.ARQOS.PASS' => {
  const meta = conversation?.id === call.conversationDisplayId ? conversation?.meta : undefined;
  // Bots have ids of their own, which may equal a user's.
  const assigneeId = meta?.assigneeType === 'AgentBot' ? undefined : meta?.assignee?.id;
  return assigneeId && assigneeId === userId
    ? 'CONVERSATION.CALLS.ARQOS.DECLINE'
    : 'CONVERSATION.CALLS.ARQOS.PASS';
};

/** Label of the red button of an incoming call. */
export const selectDeclineLabelKey = (state: RootState, call: LiveCall) => {
  if (call.backend !== 'arqos') return 'CONVERSATION.VOICE_WIDGET.REJECT_CALL';
  const conversation = selectArqosConversation(state, call);
  return !conversation && selectOwnLeadOfCall(state, call)
    ? 'CONVERSATION.CALLS.ARQOS.DECLINE'
    : arqosDeclineLabelKey(call, conversation, selectUserId(state));
};

/**
 * The conversation the call screen can open. An Arqos call needs it in the store or, in the new
 * interface, in the list of leads.
 */
export const selectCallConversationId = (
  state: RootState,
  call: LiveCall | null | undefined,
): number | undefined =>
  call?.backend === 'arqos'
    ? (selectArqosConversation(state, call)?.id ?? selectOwnLeadOfCall(state, call))
    : call?.conversationId;

/** The Arqos server has no hold, but the phone may hold the call and the user must get it back. */
export const showsHoldControl = (call: LiveCall, isOnHold: boolean) =>
  call.backend !== 'arqos' || isOnHold;
