import { combineReducers, configureStore } from '@reduxjs/toolkit';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import selectedReducer, {
  selectSelectedConversation,
  selectSelectedIds,
  toggleSelection,
} from '@/store/conversation/conversationSelectedSlice';
import type { RootState } from '@/store';
import type { Conversation } from '@/types';

import { ConversationSettingsPanel } from '../components';
import { ConversationActions } from '../ConversationActions';

jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: { View } };
});
jest.mock('react-native-gesture-handler', () => ({ ScrollView: 'ScrollView' }));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
let mockStore: { dispatch: (action: never) => unknown; getState: () => unknown };
jest.mock('@/hooks', () => ({
  useAppDispatch: () => mockStore.dispatch,
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockStore.getState()),
}));
jest.mock('@/context', () => ({
  useRefsContext: () => ({
    actionsModalSheetRef: { current: { present: jest.fn() } },
    updateParticipantSheetRef: { current: null },
  }),
  useChatWindowContext: () => ({ conversationId: 20 }),
  useContainerWidth: () => 400,
}));
jest.mock('@/components-next', () => ({ Button: 'Button' }));
jest.mock('@/components-next/common/sheet/Sheet', () => ({ Sheet: 'Sheet' }));
jest.mock('../components', () => ({
  ConversationBasicActions: 'ConversationBasicActions',
  ConversationLabelActions: 'ConversationLabelActions',
  ConversationSettingsPanel: 'ConversationSettingsPanel',
  AddParticipantList: 'AddParticipantList',
  UpdateParticipant: 'UpdateParticipant',
}));
jest.mock('../components/ConversationMetaInformation', () => ({
  ConversationMetaInformation: 'ConversationMetaInformation',
}));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/utils', () => ({ IOS_DESIGN: false }));
jest.mock('@/utils/errorUtils', () => ({ errorMessage: () => '' }));
jest.mock('@/navigation/split/usePaneRightInset', () => ({ usePaneRightInset: () => 0 }));
jest.mock('@/navigation/split/SplitViewContext', () => ({ useIsInDetailPane: () => true }));
jest.mock('@/screens/resolve-attributes/useRequiredAttributes', () => ({
  useRequiredAttributes: () => ({}),
}));
jest.mock('@/store/conversation/conversationSelectors', () => ({
  selectConversationById: () => ({ id: 20, inboxId: 5, meta: {}, labels: [] }),
}));
jest.mock('@/store/conversation/conversationActions', () => ({ conversationActions: {} }));
jest.mock('@/store/team/teamActions', () => ({
  teamActions: { fetchTeams: () => ({ type: 'fetchTeams' }) },
}));
const mockTeams: never[] = [];
jest.mock('@/store/team/teamSelectors', () => ({ selectAllTeams: () => mockTeams }));
jest.mock('@/store/settings/settingsSelectors', () => ({ selectInstallationUrl: () => '' }));
jest.mock('@/store/conversation-participant/conversationParticipantSelectors', () => ({
  selectConversationParticipantsByConversationId: () => undefined,
}));
jest.mock('@/store/inbox/inboxSelectors', () => ({ selectInboxById: () => undefined }));
jest.mock('@/store/attendance/attendanceMenu', () => ({
  ATTENDANCE_MENU_FLOWS: {},
  attendanceMenuItems: () => null,
}));
jest.mock('../../components/attendance/AttendanceFlowHost', () => ({
  useAttendanceFlow: () => ({ open: jest.fn() }),
}));

describe('changing the assignee inside a conversation', () => {
  it('targets that conversation while others are selected in the list', () => {
    const store = configureStore({
      reducer: combineReducers({ selectedConversation: selectedReducer }),
    });
    mockStore = store;
    store.dispatch(toggleSelection({ conversation: { id: 10, inboxId: 5 } as Conversation }));
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<ConversationActions />);
    });
    act(() => renderer.root.findByType(ConversationSettingsPanel).props.onChangeAssignee());

    const state = store.getState() as unknown as RootState;
    expect(selectSelectedIds(state)).toEqual([]);
    expect(selectSelectedConversation(state)?.id).toBe(20);
  });
});
