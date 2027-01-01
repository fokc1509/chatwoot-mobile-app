import { hasArqosWzzCalling } from '@/services/voice/arqos/arqosCallMapping';
import type { RootState } from '@/store';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import { selectInboxById } from '@/store/inbox/inboxSelectors';
import type { Conversation } from '@/types';

import { canCallThroughInbox } from './arqosCallSelectors';
import { selectArqosCallPermission } from './arqosPermissionSlice';
import {
  selectHasActiveCall,
  selectHasIncomingCall,
  selectIsJoining,
  selectPlacingCall,
} from './callSelectors';

export type ArqosCallButton = 'hidden' | 'idle' | 'approved' | 'waiting' | 'busy';

/** The button that calls the contact of a conversation through the Arqos server. */
export const selectArqosCallButton = (
  state: RootState,
  conversation: Conversation | undefined,
): ArqosCallButton => {
  if (!conversation?.meta?.sender?.phoneNumber) return 'hidden';
  const inbox = selectInboxById(state, conversation.inboxId);
  if (!canCallThroughInbox(state, inbox)) return 'hidden';
  if (
    selectHasActiveCall(state) ||
    selectHasIncomingCall(state) ||
    selectPlacingCall(state) ||
    selectIsJoining(state)
  ) {
    return 'busy';
  }
  // Only Meta asks the contact for permission.
  if (hasArqosWzzCalling(inbox)) return 'idle';
  // Of the primary line, which every tap tries first; the alternate has no state here.
  // The conversation only tells how it was when the app loaded it.
  const permission =
    selectArqosCallPermission(state, Number(selectCurrentUserAccountId(state)), conversation.id) ??
    { APPROVED: 'approved', REQUESTED: 'waiting' }[
      conversation.additionalAttributes?.callPermissionStatus ?? ''
    ];
  return permission === 'approved' || permission === 'waiting' ? permission : 'idle';
};
