import React, { useRef } from 'react';

import type { SheetRef } from '@/components-next/common/sheet/Sheet';
import i18n from '@/i18n';
import { useChatWindowContext } from '@/context';
import { useAppDispatch, useAppSelector } from '@/hooks';
import { conversationActions } from '@/store/conversation/conversationActions';
import { selectConversationById } from '@/store/conversation/conversationSelectors';
import { selectAllInboxes } from '@/store/inbox/inboxSelectors';
import { touchesCommercialInbox } from '@/utils/arqosLabels';

import { ARQOS_NOT_LEAD_LABEL } from '@/constants/arqos';
import { useRolePermission } from '@/hooks/useRolePermission';
import { canChangeLabels, canRemoveNotLeadLabel } from '@/utils/rolePermissions';
import { LabelActions } from '@/components-next/label-section';

interface ConversationLabelActionsProps {
  labels: string[];
}

export const ConversationLabelActions = (props: ConversationLabelActionsProps) => {
  const { labels } = props;
  const { conversationId } = useChatWindowContext();
  const dispatch = useAppDispatch();
  const conversationLabelSheetRef = useRef<SheetRef>(null);

  const canLabel = useRolePermission(canChangeLabels);
  const inboxId = useAppSelector(state => selectConversationById(state, conversationId))?.inboxId;
  const inboxes = useAppSelector(selectAllInboxes);
  const isCommercial = inboxId === undefined || touchesCommercialInbox([inboxId], inboxes);
  const canRemoveNotLead = useRolePermission(canRemoveNotLeadLabel);

  const handleLabelsUpdate = (updatedLabels: string[]) =>
    dispatch(
      conversationActions.addOrUpdateConversationLabels({
        conversationId: conversationId,
        labels: updatedLabels,
      }),
    ).unwrap();

  return (
    <LabelActions
      labels={labels}
      readOnly={!canLabel}
      lockedLabels={isCommercial && !canRemoveNotLead ? [ARQOS_NOT_LEAD_LABEL] : undefined}
      onLabelsUpdate={handleLabelsUpdate}
      sheetRef={conversationLabelSheetRef}
      titleText={i18n.t('CONVERSATION_LABELS.TITLE')}
      addLabelText={i18n.t('CONVERSATION_LABELS.ADD_LABEL')}
      searchPlaceholderText={i18n.t('CONVERSATION.ASSIGNEE.LABELS.SEARCH_LABELS')}
    />
  );
};
