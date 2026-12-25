import { combineReducers, configureStore } from '@reduxjs/toolkit';
import React from 'react';
import { Pressable } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import actionReducer from '@/store/conversation/conversationActionSlice';
import headerReducer, { setCurrentState } from '@/store/conversation/conversationHeaderSlice';
import selectedReducer, {
  selectSingleConversation,
  toggleSelection,
} from '@/store/conversation/conversationSelectedSlice';
import type { Conversation } from '@/types';

import { ActionTabs } from '../ActionTabs';

jest.mock('react-native', () =>
  Object.create(jest.requireActual('react-native'), { Pressable: { value: 'Pressable' } }),
);
jest.mock('react-native-reanimated', () => ({ __esModule: true, default: { View: 'View' } }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0, left: 0 }),
}));
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Path: 'Path' }));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
let mockStore: { dispatch: (action: never) => unknown; getState: () => unknown };
jest.mock('@/hooks', () => ({
  useAppDispatch: () => mockStore.dispatch,
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockStore.getState()),
}));
const mockPresent = jest.fn();
jest.mock('@/context', () => ({
  useContainerWidth: () => 400,
  useRefsContext: () => ({ actionsModalSheetRef: { current: { present: () => mockPresent() } } }),
}));
jest.mock('@/utils', () => ({
  IOS_DESIGN: false,
  useHaptic: () => undefined,
  useScaleAnimation: () => ({ handlers: {}, animatedStyle: {} }),
}));
jest.mock('../../common', () => ({ Icon: 'Icon' }));
jest.mock('../ActionTabBarBackground', () => ({
  ActionTabBarBackground: 'ActionTabBarBackground',
}));
jest.mock('../IOSActionBar', () => ({ IOSActionBar: 'IOSActionBar' }));

const conversation = (id: number) => ({ id, inboxId: 5 }) as Conversation;

const pressEveryButton = (marked: number[]) => {
  const store = configureStore({
    reducer: combineReducers({
      selectedConversation: selectedReducer,
      conversationHeader: headerReducer,
      conversationAction: actionReducer,
    }),
  });
  mockStore = store;
  store.dispatch(setCurrentState('Select'));
  // Left by a sheet opened from inside a conversation.
  store.dispatch(selectSingleConversation(conversation(20)));
  marked.forEach(id => store.dispatch(toggleSelection({ conversation: conversation(id) })));
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<ActionTabs />);
  });
  const buttons = renderer.root.findAllByType(Pressable);
  expect(buttons).toHaveLength(3);
  return buttons.map(button => {
    mockPresent.mockClear();
    act(() => button.props.onPress());
    return mockPresent.mock.calls.length;
  });
};

describe('bulk action bar in select mode', () => {
  it('opens no sheet while no conversation is marked', () => {
    expect(pressEveryButton([])).toEqual([0, 0, 0]);
  });

  it('opens the sheet of each action when a conversation is marked', () => {
    expect(pressEveryButton([10])).toEqual([1, 1, 1]);
  });
});
