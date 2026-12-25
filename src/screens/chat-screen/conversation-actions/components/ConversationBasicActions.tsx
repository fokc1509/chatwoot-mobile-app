import { useTailwind } from '@/theme/useTailwind';
import React, { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import { chunk } from 'lodash';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { Icon } from '@/components-next';
import {
  CalendarCheckIcon,
  HourglassIcon,
  StatusOpenIcon,
  StatusResolvedIcon,
  PendingFilledIcon,
  SnoozedFilledIcon,
  Trash,
  UndoIcon,
} from '@/svg-icons';
import type { ThemeTailwind } from '@/theme/useTailwind';
import { IOS_DESIGN, useHaptic, useScaleAnimation } from '@/utils';
import { ConversationStatus } from '@/types';
import i18n from '@/i18n';
import type { AttendanceMenuItem } from '@/store/attendance/attendanceMenu';

import { ConversationActionType } from '../ConversationActions';
import { useContainerWidth } from '@/context';
import { usePaneRightInset } from '@/navigation/split/usePaneRightInset';
import { useIsInDetailPane } from '@/navigation/split/SplitViewContext';

type ConversationActionOptionsType = {
  backgroundActionColor: string;
  backgroundActionPressedColor: string;
  borderActionColor: string;
  actionIcon: React.JSX.Element;
  iconNativeSize?: number;
  actionStatus: ConversationStatus | 'open';
  /** Commercial inbox item: opens the attendance flow instead of changing the status. */
  attendanceItem?: AttendanceMenuItem;
  label?: string;
};

const ACTIONS_PER_ROW = 4;

const conversationActionOptions: ConversationActionOptionsType[] = [
  {
    backgroundActionColor: 'bg-gray-100',
    backgroundActionPressedColor: 'bg-gray-200',
    borderActionColor: 'bg-gray-700',
    actionIcon: <StatusOpenIcon />,
    actionStatus: 'open',
  },
  {
    backgroundActionColor: 'bg-amber-100',
    backgroundActionPressedColor: 'bg-amber-200',
    borderActionColor: 'bg-amber-700',
    actionIcon: <PendingFilledIcon />,
    iconNativeSize: 32,
    actionStatus: 'pending',
  },
  {
    backgroundActionColor: 'bg-indigo-100',
    backgroundActionPressedColor: 'bg-indigo-200',
    borderActionColor: 'bg-indigo-700',
    actionIcon: <SnoozedFilledIcon />,
    iconNativeSize: 32,
    actionStatus: 'snoozed',
  },
  {
    backgroundActionColor: 'bg-green-100',
    backgroundActionPressedColor: 'bg-green-200',
    borderActionColor: 'bg-green-700',
    actionIcon: <StatusResolvedIcon />,
    actionStatus: 'resolved',
  },
];

const getAttendanceActionOptions = (
  tailwind: ThemeTailwind,
): Record<AttendanceMenuItem, ConversationActionOptionsType> => ({
  descartar: {
    backgroundActionColor: 'bg-ruby-100',
    backgroundActionPressedColor: 'bg-ruby-200',
    borderActionColor: 'bg-ruby-700',
    actionIcon: <Trash />,
    actionStatus: 'resolved',
    attendanceItem: 'descartar',
  },
  adiar: {
    backgroundActionColor: 'bg-indigo-100',
    backgroundActionPressedColor: 'bg-indigo-200',
    borderActionColor: 'bg-indigo-700',
    actionIcon: <SnoozedFilledIcon />,
    iconNativeSize: 32,
    actionStatus: 'snoozed',
    attendanceItem: 'adiar',
  },
  ia: {
    backgroundActionColor: 'bg-amber-100',
    backgroundActionPressedColor: 'bg-amber-200',
    borderActionColor: 'bg-amber-700',
    actionIcon: <PendingFilledIcon />,
    iconNativeSize: 32,
    actionStatus: 'pending',
    attendanceItem: 'ia',
  },
  agendar: {
    backgroundActionColor: 'bg-green-100',
    backgroundActionPressedColor: 'bg-green-200',
    borderActionColor: 'bg-green-700',
    actionIcon: <CalendarCheckIcon stroke={tailwind.color('text-green-700') as string} />,
    actionStatus: 'open',
    attendanceItem: 'agendar',
  },
  aguardar: {
    backgroundActionColor: 'bg-violet-100',
    backgroundActionPressedColor: 'bg-violet-200',
    borderActionColor: 'bg-violet-700',
    actionIcon: <HourglassIcon stroke={tailwind.color('text-violet-700') as string} />,
    actionStatus: 'open',
    attendanceItem: 'aguardar',
  },
  retomar: {
    backgroundActionColor: 'bg-blue-100',
    backgroundActionPressedColor: 'bg-blue-200',
    borderActionColor: 'bg-blue-700',
    actionIcon: <UndoIcon stroke={tailwind.color('text-blue-700') as string} />,
    actionStatus: 'open',
    attendanceItem: 'retomar',
  },
});

const ATTENDANCE_LABEL_KEYS: Record<AttendanceMenuItem, string> = {
  descartar: 'ATTENDANCE.MENU.DESCARTAR',
  adiar: 'ATTENDANCE.MENU.ADIAR',
  ia: 'ATTENDANCE.MENU.IA',
  agendar: 'ATTENDANCE.MENU.AGENDAR',
  aguardar: 'ATTENDANCE.MENU.AGUARDAR',
  retomar: 'ATTENDANCE.MENU.RETOMAR',
};

// Commercial inbox: "open" stays, the other status items become the attendance items.
const buildAttendanceOptions = (
  items: AttendanceMenuItem[],
  tailwind: ThemeTailwind,
): ConversationActionOptionsType[] => {
  const attendanceActionOptions = getAttendanceActionOptions(tailwind);
  return [
    conversationActionOptions[0],
    ...items.map(item => ({
      ...attendanceActionOptions[item],
      label: i18n.t(ATTENDANCE_LABEL_KEYS[item]),
    })),
  ];
};

type ConversationActionOptionProps = {
  /** Last tile of its row: no right margin. */
  isLastInRow: boolean;
  /** First row: tiles share the width. Wrapped rows keep the tile width to line up with it. */
  fillRow: boolean;
  /** Commercial inbox menu: longer labels, so the iOS / pane tiles are stacked and taller. */
  isAttendanceMenu: boolean;
  conversationAction: ConversationActionOptionsType;
  status: ConversationStatus | undefined;
  isMuted: boolean | false;
  updateConversationStatus: (type: ConversationActionType, status?: ConversationStatus) => void;
  onAttendanceAction?: (item: AttendanceMenuItem) => void;
};

const ConversationActionOption = (props: ConversationActionOptionProps) => {
  const tailwind = useTailwind();
  const {
    isLastInRow,
    fillRow,
    isAttendanceMenu,
    conversationAction,
    status,
    updateConversationStatus,
    isMuted,
    onAttendanceAction,
  } = props;

  const hapticSelection = useHaptic();

  const handleActionOptionPress = () => {
    hapticSelection?.();
    if (conversationAction.attendanceItem) {
      onAttendanceAction?.(conversationAction.attendanceItem);
      return;
    }
    updateConversationStatus('status', conversationAction.actionStatus as ConversationStatus);
  };
  const actionActive = useSharedValue(0);

  const { handlers, animatedStyle } = useScaleAnimation();
  const isInPane = useIsInDetailPane() || IOS_DESIGN;
  const rowWidth = useContainerWidth() - usePaneRightInset();
  const paneTileWidth = (rowWidth - 32 - (ACTIONS_PER_ROW - 1) * 6) / ACTIONS_PER_ROW;
  const isStacked = isAttendanceMenu || paneTileWidth < 100;
  const ACTION_WIDTH = (rowWidth - 32 - 12 * (ACTIONS_PER_ROW - 1)) / ACTIONS_PER_ROW;

  useEffect(() => {
    // Attendance items are actions, not statuses: never shown as the current one.
    if (!conversationAction.attendanceItem && conversationAction.actionStatus === status) {
      actionActive.value = withSpring(1);
    } else {
      actionActive.value = withSpring(0);
    }
  }, [
    actionActive,
    conversationAction.actionStatus,
    conversationAction.attendanceItem,
    status,
    isMuted,
  ]);

  const actionBorderColor = tailwind.color(conversationAction.borderActionColor) as string;

  const activeActionContainerStyle = useAnimatedStyle(() => {
    return {
      borderColor: interpolateColor(actionActive.value, [0, 1], ['transparent', actionBorderColor]),
    };
  });

  if (isInPane) {
    const isActive =
      !conversationAction.attendanceItem && conversationAction.actionStatus === status;
    return (
      <Animated.View
        style={[
          // Attendance tiles keep the four-column width so that wrapped rows line up.
          tailwind.style(
            isAttendanceMenu ? `w-[${paneTileWidth}px]` : 'flex-1',
            isLastInRow ? '' : 'mr-1.5',
          ),
          animatedStyle,
        ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: isActive }}
          style={({ pressed }) =>
            tailwind.style(
              isStacked
                ? `${isAttendanceMenu ? 'h-[74px]' : 'h-[58px]'} items-center justify-center gap-1 rounded-[12px] px-1`
                : 'h-11 flex-row items-center justify-center gap-1 rounded-[10px] px-1',
              isActive
                ? conversationAction.backgroundActionColor
                : pressed
                  ? 'bg-gray-100'
                  : 'bg-white',
            )
          }
          onPress={handleActionOptionPress}
          {...handlers}>
          {conversationAction.iconNativeSize ? (
            <View
              style={tailwind.style(
                isStacked ? 'h-5 w-5' : 'h-[18px] w-[18px]',
                'items-center justify-center',
              )}>
              <View
                style={{
                  transform: [{ scale: (isStacked ? 20 : 18) / conversationAction.iconNativeSize }],
                }}>
                {conversationAction.actionIcon}
              </View>
            </View>
          ) : (
            <Icon icon={conversationAction.actionIcon} size={isStacked ? 20 : 18} />
          )}
          <Animated.Text
            numberOfLines={isAttendanceMenu ? 2 : 1}
            style={tailwind.style(
              isStacked
                ? 'text-[13px] leading-[16px] font-inter-medium-24 text-gray-950'
                : 'flex-shrink text-[15px] leading-[20px] font-inter-medium-24 text-gray-950',
              isAttendanceMenu ? 'text-center' : '',
              conversationAction.label ? '' : 'capitalize',
            )}>
            {conversationAction.label ??
              i18n.t(
                `CONVERSATION_ACTION.OPTIONS.${conversationAction.actionStatus.toUpperCase()}`,
              )}
          </Animated.Text>
        </Pressable>
      </Animated.View>
    );
  }

  return (
    <Animated.View
      style={[tailwind.style(fillRow ? 'flex-1' : '', isLastInRow ? '' : 'mr-3'), animatedStyle]}>
      <Pressable
        style={({ pressed }) => [
          tailwind.style(
            'flex items-center justify-between rounded-xl pt-7 pb-3',
            `w-[${ACTION_WIDTH}px]`,
            conversationAction.backgroundActionColor,
            pressed ? conversationAction.backgroundActionPressedColor : '',
          ),
        ]}
        onPress={handleActionOptionPress}
        {...handlers}>
        <Animated.View
          style={[
            tailwind.style('absolute inset-0 border-2 rounded-xl'),
            activeActionContainerStyle,
          ]}
        />
        <Icon icon={conversationAction.actionIcon} size={32} />
        <Animated.Text
          style={tailwind.style(
            'text-md font-inter-normal-20 leading-[17px] tracking-[0.32px] text-center pt-5 text-gray-950 ',
            conversationAction.label ? '' : 'capitalize',
          )}>
          {conversationAction.label ??
            i18n.t(`CONVERSATION_ACTION.OPTIONS.${conversationAction.actionStatus.toUpperCase()}`)}
        </Animated.Text>
      </Pressable>
    </Animated.View>
  );
};

type ConversationBasicActionsProps = {
  status: ConversationStatus | undefined;
  updateConversationStatus: (type: ConversationActionType, status?: ConversationStatus) => void;
  isMuted: boolean | false;
  /** From attendanceMenuItems: null/undefined keeps the default status items; [] leaves only open. */
  attendanceItems?: AttendanceMenuItem[] | null;
  onAttendanceAction?: (item: AttendanceMenuItem) => void;
};

export const ConversationBasicActions = (props: ConversationBasicActionsProps) => {
  const tailwind = useTailwind();
  const { status, updateConversationStatus, isMuted, attendanceItems, onAttendanceAction } = props;
  const options = attendanceItems
    ? buildAttendanceOptions(attendanceItems, tailwind)
    : conversationActionOptions;

  return (
    <Animated.View style={tailwind.style('px-4 pt-5')}>
      {chunk(options, ACTIONS_PER_ROW).map((row, rowIndex) => (
        <View key={rowIndex} style={tailwind.style('flex flex-row', rowIndex > 0 ? 'mt-3' : '')}>
          {row.map((conversationAction, index) => (
            <ConversationActionOption
              key={index}
              isLastInRow={index === row.length - 1}
              fillRow={rowIndex === 0}
              isAttendanceMenu={!!attendanceItems}
              onAttendanceAction={onAttendanceAction}
              conversationAction={conversationAction}
              status={status}
              isMuted={isMuted}
              updateConversationStatus={updateConversationStatus}
            />
          ))}
        </View>
      ))}
    </Animated.View>
  );
};
