import React, { useCallback, useMemo, useRef } from 'react';
import { useAppDispatch, useAppSelector } from '@/hooks';
import {
  resetActionState,
  selectCurrentActionState,
} from '@/store/conversation/conversationActionSlice';

import { Sheet } from '@/components-next/common/sheet/Sheet';
import { useRefsContext } from '@/context';
import {
  UpdateAssignee,
  UpdateStatus,
  UpdateLabels,
  UpdateTeam,
  UpdatePriority,
} from '@/screens/conversations/components/conversation-actions';

const ActionBottomSheet = () => {
  const dispatch = useAppDispatch();
  const currentActionState = useAppSelector(selectCurrentActionState);

  const { actionsModalSheetRef } = useRefsContext();

  const actionHeight = useMemo(() => {
    switch (currentActionState) {
      case 'Assign':
        return 400;
      case 'Status':
        return 250;
      case 'Label':
        return 368;
      case 'Priority':
        return 300;
      case 'TeamAssign':
        return 400;
      default:
        return 250;
    }
  }, [currentActionState]);

  const isScrollable =
    currentActionState === 'Assign' ||
    currentActionState === 'Label' ||
    currentActionState === 'TeamAssign';

  // Arqos: the attendance flows open a native modal, which must wait for this sheet to close.
  const afterDismissRef = useRef<(() => void) | null>(null);
  const runAfterDismiss = useCallback((callback: () => void) => {
    afterDismissRef.current = callback;
  }, []);

  // A dismissal that was never reported leaves its flow behind: drop it on the next opening.
  const dropAfterDismiss = useCallback(() => {
    afterDismissRef.current = null;
  }, []);

  const handleOnDismiss = () => {
    dispatch(resetActionState());
    const afterDismiss = afterDismissRef.current;
    afterDismissRef.current = null;
    afterDismiss?.();
  };

  return (
    <Sheet
      ref={actionsModalSheetRef}
      height={actionHeight}
      scrollable={isScrollable}
      onWillPresent={dropAfterDismiss}
      onDismiss={handleOnDismiss}>
      {currentActionState === 'Assign' ? <UpdateAssignee /> : null}
      {currentActionState === 'TeamAssign' ? <UpdateTeam /> : null}
      {currentActionState === 'Status' ? <UpdateStatus runAfterDismiss={runAfterDismiss} /> : null}
      {currentActionState === 'Label' ? <UpdateLabels /> : null}
      {currentActionState === 'Priority' ? <UpdatePriority /> : null}
    </Sheet>
  );
};

export default ActionBottomSheet;
