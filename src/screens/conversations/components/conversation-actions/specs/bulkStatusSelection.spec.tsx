import { combineReducers, configureStore } from '@reduxjs/toolkit';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import * as DropdownMenu from 'zeego/dropdown-menu';

import { IOSActionBar } from '@/components-next/action-tabs/IOSActionBar';
import headerReducer, {
  selectCurrentState,
  setCurrentState,
} from '@/store/conversation/conversationHeaderSlice';
import selectedReducer, {
  selectSelectedIds,
  toggleSelection,
} from '@/store/conversation/conversationSelectedSlice';
import type { RootState } from '@/store';
import type { Conversation } from '@/types';

import { UpdateStatus } from '../UpdateStatus';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
const mockArqos = { ARQOS_DISABLE_BULK_STATUS: true };
jest.mock('@/constants/arqos', () => ({
  get ARQOS_DISABLE_BULK_STATUS() {
    return mockArqos.ARQOS_DISABLE_BULK_STATUS;
  },
}));
jest.mock('react-native-reanimated', () => {
  const { View, Text } = jest.requireActual('react-native');
  return { __esModule: true, default: { View, Text } };
});
jest.mock('zeego/dropdown-menu', () => ({
  Root: 'Root',
  Trigger: 'Trigger',
  Content: 'Content',
  Group: 'Group',
  Label: 'Label',
  Item: 'Item',
  ItemIcon: 'ItemIcon',
  ItemTitle: 'ItemTitle',
}));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
let mockStore: { dispatch: (action: never) => unknown; getState: () => unknown };
jest.mock('@/hooks', () => ({
  useAppDispatch: () => mockStore.dispatch,
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockStore.getState()),
}));
jest.mock('@/context', () => ({
  useRefsContext: () => ({ actionsModalSheetRef: { current: { dismiss: jest.fn() } } }),
}));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn() }) }));
jest.mock('@/components-next', () => ({ BottomSheetHeader: 'BottomSheetHeader', Icon: 'Icon' }));
jest.mock('@/components-next/action-tabs/ToolbarButton', () => ({
  ToolbarButton: 'ToolbarButton',
}));
jest.mock('@/components-next/action-tabs/ActionTabBarBackground', () => ({
  ActionTabBarBackground: 'ActionTabBarBackground',
}));
jest.mock('@/svg-icons', () => ({
  CalendarCheckIcon: 'A',
  HourglassIcon: 'B',
  Trash: 'C',
  UndoIcon: 'D',
  CheckCircleIcon: 'E',
  PersonCircleGlyph: 'F',
  TagGlyph: 'G',
}));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/utils', () => ({ getStatusTypeIcon: () => null, useHaptic: () => undefined }));
const mockBulkAction = jest.fn((payload: unknown) => ({ type: 'bulkAction', payload }));
jest.mock('@/store/conversation/conversationActions', () => ({
  conversationActions: { bulkAction: (payload: unknown) => mockBulkAction(payload) },
}));
jest.mock('@/store/conversation/conversationSelectors', () => ({
  selectConversationsState: () => ({ entities: {} }),
}));
jest.mock('@/store/inbox/inboxSelectors', () => ({ selectInboxById: () => undefined }));
jest.mock('@/store/attendance/attendanceMenu', () => ({
  ATTENDANCE_MENU_FLOWS: {},
  attendanceMenuItems: () => null,
}));
jest.mock('@/screens/chat-screen/components/attendance/AttendanceFlowHost', () => ({
  useAttendanceFlow: () => ({ open: jest.fn() }),
}));
jest.mock('@/screens/resolve-attributes/useRequiredAttributes', () => ({
  useRequiredAttributes: () => ({
    getBulkStatusIds: (_status: string, ids: number[]) => ids,
    hasMissingAttributes: () => false,
    openResolveForm: jest.fn(),
  }),
}));

// Reads the role permissions of the signed-in user from `auth`.
const authWith =
  (account: Record<string, unknown> = {}) =>
  () => ({
    user: { account_id: 7, accounts: [{ id: 7, role: 'agent', permissions: [], ...account }] },
  });

const renderInSelectMode = (element: React.ReactElement, account?: Record<string, unknown>) => {
  const store = configureStore({
    reducer: combineReducers({
      auth: authWith(account),
      selectedConversation: selectedReducer,
      conversationHeader: headerReducer,
    }),
  });
  mockStore = store;
  store.dispatch(setCurrentState('Select'));
  store.dispatch(toggleSelection({ conversation: { id: 10, inboxId: 5 } as Conversation }));
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  return { root: renderer.root, state: () => store.getState() as unknown as RootState };
};

describe('bulk status change disabled (Arqos)', () => {
  beforeEach(() => mockBulkAction.mockClear());

  it('renders no Status action in the iOS bar, only labels and assignment', () => {
    const { root } = renderInSelectMode(<IOSActionBar barLeft={0} bottom={0} />);
    const labels = root
      .findAll(node => (node.type as unknown) === 'ToolbarButton')
      .map(node => node.props.label);
    expect(labels).toEqual(['CONVERSATION.BULK.LABEL', 'CONVERSATION.BULK.ASSIGN']);
    expect(root.findAllByType(DropdownMenu.Item)).toHaveLength(0);
  });

  it.each([
    ['conversation_label_manage', ['CONVERSATION.BULK.LABEL']],
    ['conversation_agent_manage', ['CONVERSATION.BULK.ASSIGN']],
    ['conversation_manage', []],
  ])('shows in the iOS bar only what %s allows', (permission, expected) => {
    const { root } = renderInSelectMode(<IOSActionBar barLeft={0} bottom={0} />, {
      custom_role_id: 3,
      permissions: [permission],
    });
    const labels = root
      .findAll(node => (node.type as unknown) === 'ToolbarButton')
      .map(node => node.props.label);
    expect(labels).toEqual(expected);
  });

  it('changes no status from the sheet while conversations are marked', () => {
    const { root } = renderInSelectMode(<UpdateStatus />);
    act(() => root.findAll(node => !!node.props.onPress)[0].props.onPress());
    expect(mockBulkAction).not.toHaveBeenCalled();
  });
});

describe('bulk status change with the Arqos switch off', () => {
  beforeEach(() => {
    mockArqos.ARQOS_DISABLE_BULK_STATUS = false;
    mockBulkAction.mockClear();
  });
  afterEach(() => {
    mockArqos.ARQOS_DISABLE_BULK_STATUS = true;
  });

  const expectSelectModeLeftClean = (state: RootState) => {
    expect(mockBulkAction).toHaveBeenCalledWith(expect.objectContaining({ ids: [10] }));
    expect(selectCurrentState(state)).toBe('none');
    expect(selectSelectedIds(state)).toEqual([]);
  };

  it('from the status sheet leaves no selection behind', () => {
    const { root, state } = renderInSelectMode(<UpdateStatus />);
    act(() => root.findAll(node => !!node.props.onPress)[0].props.onPress());
    expectSelectModeLeftClean(state());
  });

  it('from the iOS action bar leaves no selection behind', () => {
    const { root, state } = renderInSelectMode(<IOSActionBar barLeft={0} bottom={0} />);
    act(() => root.findAllByType(DropdownMenu.Item)[0].props.onSelect());
    expectSelectModeLeftClean(state());
  });
});
