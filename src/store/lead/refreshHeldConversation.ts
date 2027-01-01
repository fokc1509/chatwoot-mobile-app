import { createAsyncThunk } from '@reduxjs/toolkit';

import type { RootState } from '@/store';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import { selectConversationById } from '@/store/conversation/conversationSelectors';
import { ConversationService } from '@/store/conversation/conversationService';
import { updateConversation } from '@/store/conversation/conversationSlice';

import { selectLeadByDisplayId, selectLeadsAccountId } from './leadSelectors';

/** The server refuses the broker the conversation of a lead with the IA. */
const isWithIA = (state: RootState, conversationId: number): boolean =>
  selectLeadsAccountId(state) === selectCurrentUserAccountId(state) &&
  selectLeadByDisplayId(state, conversationId)?.pode_abrir === false;

/**
 * Brings up to date the copy of a conversation in memory, all but its messages: in the new interface
 * no list of conversations does it. Nobody asked for it, so a failure is silent and keeps the copy.
 */
export const refreshHeldConversation = createAsyncThunk<void, number, { state: RootState }>(
  'leads/refreshHeldConversation',
  async (conversationId, { dispatch, getState }) => {
    const isHeld = () => !!selectConversationById(getState(), conversationId);
    if (!isHeld() || isWithIA(getState(), conversationId)) return;
    const { conversation } = await ConversationService.fetchConversation(conversationId, {
      skipGlobalErrorHandler: true,
    });
    if (isHeld()) dispatch(updateConversation(conversation));
  },
);
