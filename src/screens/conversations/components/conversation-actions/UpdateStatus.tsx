import { useTailwind } from '@/theme/useTailwind';
import React from 'react';
import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { ARQOS_DISABLE_BULK_STATUS } from '@/constants/arqos';
import { useRefsContext } from '@/context';
import { ConversationStatus, StatusCollection } from '@/types';
import { getStatusTypeIcon, useHaptic } from '@/utils';
import { BottomSheetHeader, Icon } from '@/components-next';
import { useAppDispatch, useAppSelector } from '@/hooks';
import {
  clearSelection,
  selectSelectedConversation,
  selectSelectedIds,
} from '@/store/conversation/conversationSelectedSlice';
import { conversationActions } from '@/store/conversation/conversationActions';
import { setCurrentState } from '@/store/conversation/conversationHeaderSlice';
import { selectConversationsState } from '@/store/conversation/conversationSelectors';
import { useRequiredAttributes } from '@/screens/resolve-attributes/useRequiredAttributes';
import i18n from '@/i18n';
import { StatusOptions } from '@/types';
import { CalendarCheckIcon, HourglassIcon, Trash, UndoIcon } from '@/svg-icons';
import { selectInboxById } from '@/store/inbox/inboxSelectors';
import {
  ATTENDANCE_MENU_FLOWS,
  AttendanceMenuItem,
  attendanceMenuItems,
} from '@/store/attendance/attendanceMenu';
import { useAttendanceFlow } from '@/screens/chat-screen/components/attendance/AttendanceFlowHost';
type StatusCellProps = {
  value: StatusCollection;
  isLastItem: boolean;
  onPress: (status: ConversationStatus) => void;
  /** Attendance items show their own label instead of the status name. */
  label?: string;
};

const StatusList: StatusCollection[] = [
  { id: 'open', icon: getStatusTypeIcon('open') },
  { id: 'pending', icon: getStatusTypeIcon('pending') },
  { id: 'snoozed', icon: getStatusTypeIcon('snoozed') },
  { id: 'resolved', icon: getStatusTypeIcon('resolved') },
];

const StatusCell = (props: StatusCellProps) => {
  const tailwind = useTailwind();
  const { value, isLastItem, onPress, label } = props;
  return (
    <Pressable
      onPress={() => onPress(value.id)}
      style={tailwind.style('flex flex-row items-center')}>
      <Animated.View>
        <Icon icon={value.icon} size={24} />
      </Animated.View>
      <Animated.View
        style={tailwind.style(
          'flex-1 ml-3 flex-row justify-between py-[11px] pr-3',
          !isLastItem ? 'border-b-[1px] border-blackA-A3' : '',
        )}>
        <Animated.Text
          style={tailwind.style(
            'text-base text-gray-950 font-inter-420-20 leading-[21px] tracking-[0.16px]',
            label ? '' : 'capitalize',
          )}>
          {label ??
            i18n.t(`CONVERSATION.ASSIGNEE.STATUS.OPTIONS.${StatusOptions[value.id].toUpperCase()}`)}
        </Animated.Text>
      </Animated.View>
    </Pressable>
  );
};

// Commercial inbox (single conversation): status items replaced by the attendance items.
const ATTENDANCE_CELLS: Record<AttendanceMenuItem, { value: StatusCollection; labelKey: string }> =
  {
    descartar: {
      value: { id: 'resolved', icon: <Trash /> },
      labelKey: 'ATTENDANCE.MENU.DESCARTAR',
    },
    adiar: {
      value: { id: 'snoozed', icon: getStatusTypeIcon('snoozed') },
      labelKey: 'ATTENDANCE.MENU.ADIAR',
    },
    ia: {
      value: { id: 'pending', icon: getStatusTypeIcon('pending') },
      labelKey: 'ATTENDANCE.MENU.IA',
    },
    agendar: {
      value: { id: 'open', icon: <CalendarCheckIcon /> },
      labelKey: 'ATTENDANCE.MENU.AGENDAR',
    },
    aguardar: {
      value: { id: 'open', icon: <HourglassIcon /> },
      labelKey: 'ATTENDANCE.MENU.AGUARDAR',
    },
    retomar: {
      value: { id: 'open', icon: <UndoIcon /> },
      labelKey: 'ATTENDANCE.MENU.RETOMAR',
    },
  };

const filterStatusList = (status: ConversationStatus) => {
  return StatusList.filter(item => item.id !== status);
};

type UpdateStatusProps = {
  /** Runs a callback once the hosting sheet has closed (iOS drops a modal presented before that). */
  runAfterDismiss?: (callback: () => void) => void;
};

export const UpdateStatus = ({ runAfterDismiss }: UpdateStatusProps) => {
  const tailwind = useTailwind();
  const { actionsModalSheetRef } = useRefsContext();

  const dispatch = useAppDispatch();
  const selectedIds = useAppSelector(selectSelectedIds);
  const selectedConversation = useAppSelector(selectSelectedConversation);
  const isMultipleConversationsSelected = selectedIds.length !== 0;
  const inbox = useAppSelector(state =>
    selectedConversation ? selectInboxById(state, selectedConversation.inboxId) : undefined,
  );
  const attendanceFlow = useAttendanceFlow();
  // Bulk selection keeps the default status list.
  const attendanceItems = isMultipleConversationsSelected
    ? null
    : attendanceMenuItems({
        inbox,
        status: selectedConversation?.status,
        labels: selectedConversation?.labels,
      });
  const defaultStatusList = isMultipleConversationsSelected
    ? StatusList
    : filterStatusList(selectedConversation?.status || 'open');
  const statusList = attendanceItems
    ? defaultStatusList.filter(item => item.id === 'open')
    : defaultStatusList;

  const conversations = useAppSelector(selectConversationsState).entities;
  const { hasMissingAttributes, openResolveForm, getBulkStatusIds } = useRequiredAttributes();

  const hapticSelection = useHaptic();

  const handleStatusPress = (status: ConversationStatus) => {
    hapticSelection?.();
    if (isMultipleConversationsSelected) {
      if (ARQOS_DISABLE_BULK_STATUS) return;
      const ids = getBulkStatusIds(status, selectedIds);
      if (ids.length === 0) return;
      const payload = { type: 'Conversation', ids, fields: { status } };
      dispatch(conversationActions.bulkAction(payload));
      actionsModalSheetRef.current?.dismiss();
      dispatch(clearSelection());
      dispatch(setCurrentState('none'));
    } else {
      if (!selectedConversation?.id) return;
      if (status === 'resolved' && hasMissingAttributes(conversations[selectedConversation.id])) {
        actionsModalSheetRef.current?.dismiss();
        openResolveForm({ conversationId: selectedConversation.id });
        return;
      }
      dispatch(
        conversationActions.toggleConversationStatus({
          conversationId: selectedConversation?.id,
          payload: {
            status,
            snoozed_until: null,
          },
        }),
      );
      actionsModalSheetRef.current?.dismiss();
    }
  };

  const handleAttendancePress = (item: AttendanceMenuItem) => {
    hapticSelection?.();
    if (!selectedConversation?.id) return;
    // Close the sheet first; the flow host shows its own modal.
    const { id: conversationId } = selectedConversation;
    const openFlow = () => attendanceFlow.open(ATTENDANCE_MENU_FLOWS[item], { conversationId });
    if (runAfterDismiss) runAfterDismiss(openFlow);
    else openFlow();
    actionsModalSheetRef.current?.dismiss();
  };

  return (
    <View>
      <BottomSheetHeader headerText={i18n.t('CONVERSATION.CHANGE_STATUS')} />
      <Animated.View style={tailwind.style('py-1 pl-3')}>
        {statusList.map((value, index) => (
          <StatusCell
            key={index}
            {...{
              value,
              isLastItem: index === statusList.length - 1 && !attendanceItems?.length,
            }}
            onPress={() => handleStatusPress(value.id)}
          />
        ))}
        {attendanceItems?.map((item, index) => (
          <StatusCell
            key={item}
            value={ATTENDANCE_CELLS[item].value}
            label={i18n.t(ATTENDANCE_CELLS[item].labelKey)}
            isLastItem={index === attendanceItems.length - 1}
            onPress={() => handleAttendancePress(item)}
          />
        ))}
      </Animated.View>
    </View>
  );
};
