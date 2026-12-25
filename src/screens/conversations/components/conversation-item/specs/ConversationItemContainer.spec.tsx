import { combineReducers, configureStore } from '@reduxjs/toolkit';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { Swipeable } from '@/components-next/common';
import headerReducer, { setCurrentState } from '@/store/conversation/conversationHeaderSlice';
import selectedReducer, {
  selectSelectedConversation,
  selectSelectedIds,
  toggleSelection,
} from '@/store/conversation/conversationSelectedSlice';
import type { RootState } from '@/store';
import type { Conversation } from '@/types';

import { ConversationItemContainer } from '../ConversationItemContainer';

jest.mock('react-native-reanimated', () => {
  const { View, Text } = jest.requireActual('react-native');
  return { __esModule: true, default: { View, Text } };
});
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
let mockStore: { dispatch: (action: never) => unknown; getState: () => unknown };
jest.mock('@/hooks', () => ({
  useAppDispatch: () => mockStore.dispatch,
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockStore.getState()),
}));
const mockPresent = jest.fn();
jest.mock('@/context', () => ({
  useRefsContext: () => ({ actionsModalSheetRef: { current: { present: () => mockPresent() } } }),
}));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ dispatch: jest.fn() }) }));
jest.mock('@/navigation/split/SplitViewContext', () => ({ useSplitView: () => null }));
jest.mock('@/navigation/split/SelectedRowBackground', () => ({
  SelectedRowBackground: 'SelectedRowBackground',
}));
jest.mock('@/components-next/common', () => ({ Swipeable: 'Swipeable', Icon: 'Icon' }));
jest.mock('@/svg-icons', () => ({ MarkAsRead: 'A', MarkAsUnRead: 'B', StatusIcon: 'C' }));
jest.mock('../ConversationItem', () => ({ ConversationItem: 'ConversationItem' }));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/utils', () => ({
  isContactTyping: () => false,
  getLastMessage: () => null,
  getTypingUsersText: () => '',
}));
jest.mock('@/store/conversation/conversationActions', () => ({ conversationActions: {} }));
jest.mock('@/store/inbox/inboxSelectors', () => ({ selectInboxById: () => undefined }));
jest.mock('@/store/contact/contactSelectors', () => ({ selectContactById: () => undefined }));
jest.mock('@/store/label/labelSelectors', () => ({ selectAllLabels: () => null }));
jest.mock('@/store/conversation/conversationTypingSlice', () => ({
  selectTypingUsersByConversationId: () => () => null,
}));

const conversation = (id: number) =>
  ({ id, inboxId: 5, unreadCount: 0, meta: { sender: { id: 1, name: 'Maria' } } }) as Conversation;

const swipeStatus = (state: 'Select' | 'none') => {
  const store = configureStore({
    reducer: combineReducers({
      selectedConversation: selectedReducer,
      conversationHeader: headerReducer,
    }),
  });
  mockStore = store;
  store.dispatch(toggleSelection({ conversation: conversation(10) }));
  store.dispatch(setCurrentState(state));
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <ConversationItemContainer
        conversationItem={conversation(20)}
        index={0}
        openedRowIndex={{ value: null } as never}
      />,
    );
  });
  act(() => renderer.root.findByType(Swipeable).props.handleRightElementPress());
  return store.getState() as unknown as RootState;
};

describe('status action of one conversation in the list', () => {
  beforeEach(() => mockPresent.mockClear());

  it('ignores the selection a finished bulk action left behind', () => {
    const state = swipeStatus('none');
    expect(selectSelectedIds(state)).toEqual([]);
    expect(selectSelectedConversation(state)?.id).toBe(20);
    expect(mockPresent).toHaveBeenCalledTimes(1);
  });

  it('does nothing while the list is in select mode', () => {
    const state = swipeStatus('Select');
    expect(mockPresent).not.toHaveBeenCalled();
    expect(selectSelectedIds(state)).toEqual([10]);
    expect(selectSelectedConversation(state)).toBeNull();
  });
});
