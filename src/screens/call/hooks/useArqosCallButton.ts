import { useAppDispatch, useAppSelector } from '@/hooks';
import { arqosCallerOf } from '@/services/voice/arqos/arqosOutbound';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import { arqosAlternateFlow } from '@/store/call/arqosAlternateFlow';
import { selectArqosCallButton } from '@/store/call/arqosCallButton';
import { selectConversationById } from '@/store/conversation/conversationSelectors';

/** Calls the contact of a conversation through the Arqos server, when its inbox can. */
export const useArqosCallButton = (conversationId: number | undefined) => {
  const dispatch = useAppDispatch();
  const accountId = useAppSelector(selectCurrentUserAccountId);
  const conversation = useAppSelector(state =>
    conversationId ? selectConversationById(state, conversationId) : undefined,
  );
  const button = useAppSelector(state => selectArqosCallButton(state, conversation));

  const call = () => {
    if (!accountId || !conversation) return;
    // Shows its own notices and dialogs.
    dispatch((thunkDispatch, getState) =>
      arqosAlternateFlow.run(thunkDispatch, getState, {
        accountId,
        conversationDisplayId: conversation.id,
        inboxId: conversation.inboxId,
        caller: arqosCallerOf(conversation),
      }),
    );
  };

  return {
    isVisible: button !== 'hidden',
    isBusy: button === 'busy',
    isApproved: button === 'approved',
    call,
  };
};
