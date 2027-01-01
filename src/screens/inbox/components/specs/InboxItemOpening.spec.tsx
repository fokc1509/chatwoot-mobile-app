import React from 'react';
import { act, create } from 'react-test-renderer';

import { Swipeable } from '@/components-next';
import { conversationActions } from '@/store/conversation/conversationActions';
import type { Notification } from '@/types/Notification';

import { InboxItemContainerComponent } from '../InboxItemContainer';

// Opening a notification on a phone. The wide screen is in InboxItemContainer.spec.tsx.
jest.mock('react-native-reanimated', () => {
  const { View, Text } = jest.requireActual('react-native');
  return { __esModule: true, default: { View, Text } };
});
jest.mock('@/theme/appearance', () => ({ useAppAppearance: () => 'light' }));

let mockNova = false;
const mockDispatch = jest.fn();
jest.mock('@/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: () => unknown) => selector(),
}));
jest.mock('@/store/arqos-interface/arqosInterfaceSelectors', () => ({
  selectNovaInterface: () => mockNova,
}));
jest.mock('@/navigation/split/SplitViewContext', () => ({ useSplitView: () => null }));
const mockNavegar = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ dispatch: mockNavegar }),
  StackActions: { push: (...args: unknown[]) => args },
}));
jest.mock('@/components-next', () => ({ Swipeable: 'Swipeable', Icon: 'Icon' }));
jest.mock('../InboxItem', () => ({ InboxItem: 'InboxItem' }));
jest.mock('@/navigation/split/SelectedRowBackground', () => ({
  SelectedRowBackground: 'SelectedRowBackground',
}));
jest.mock('@/svg-icons', () => ({ MarkAsRead: 'x', MarkAsUnRead: 'x', DeleteIcon: 'x' }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/store/conversation/conversationActions', () => ({
  conversationActions: { fetchConversation: jest.fn(id => `fetch ${id}`) },
}));
jest.mock('@/store/notification/notificationAction', () => ({
  notificationActions: { markAsRead: jest.fn(() => 'read') },
}));
jest.mock('@/store/inbox/inboxSelectors', () => ({ selectInboxById: jest.fn() }));

const ROTA = ['ChatScreen', { conversationId: 11, isConversationOpenedExternally: false }];
let chegar: () => void;
const tocar = async () => {
  const item = { primaryActor: { id: 11 }, notificationType: 'conversation_assignment' };
  const linha = (
    <InboxItemContainerComponent
      item={{ ...item, lastActivityAt: 1 } as Notification}
      index={0}
      openedRowIndex={{ value: null } as never}
    />
  );
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(linha);
  });
  await act(async () => void tree.root.findByType(Swipeable).props.handlePress());
};

beforeEach(() => {
  jest.clearAllMocks();
  mockDispatch.mockImplementation(acao =>
    acao === 'read' ? undefined : new Promise<void>(resolve => (chegar = resolve)),
  );
});

describe('opening a notification', () => {
  it('in the old interface asks for the conversation and opens it when it arrives', async () => {
    mockNova = false;
    await tocar();
    expect(mockDispatch.mock.calls).toEqual([['read'], ['fetch 11']]);
    expect(mockNavegar).not.toHaveBeenCalled();

    await act(async () => chegar());
    expect(mockNavegar.mock.calls).toEqual([[ROTA]]);
  });

  // The server refuses the conversation of a lead with the IA: the route says what may be opened.
  it('in the new one opens at once, without asking for the conversation', async () => {
    mockNova = true;
    await tocar();
    expect(mockDispatch.mock.calls).toEqual([['read']]);
    expect(conversationActions.fetchConversation).not.toHaveBeenCalled();
    expect(mockNavegar.mock.calls).toEqual([[ROTA]]);
  });
});
