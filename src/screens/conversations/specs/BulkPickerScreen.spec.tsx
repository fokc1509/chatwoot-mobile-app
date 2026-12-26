import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { FlatList } from 'react-native';
import BulkPickerScreen from '../BulkPickerScreen';
import { useAppDispatch, useAppSelector } from '@/hooks';
import { selectUser } from '@/store/auth/authSelectors';
import { selectAllInboxes } from '@/store/inbox/inboxSelectors';
import { showToast } from '@/utils/toastUtils';
import { conversationActions } from '@/store/conversation/conversationActions';
import { selectConversationsState } from '@/store/conversation/conversationSelectors';
import {
  selectSelectedIds,
  selectSelectedInboxes,
  selectSelectedConversations,
} from '@/store/conversation/conversationSelectedSlice';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

jest.mock('@/store/conversation/conversationActions', () => ({
  conversationActions: {
    bulkAction: Object.assign(
      jest.fn((payload: unknown) => ({ type: 'bulkAction', payload })),
      { rejected: { match: (action?: { type: string }) => action?.type === 'rejected' } },
    ),
  },
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('react-redux', () => ({
  shallowEqual: (a: unknown, b: unknown) => a === b,
}));

jest.mock('@/hooks', () => ({
  useAppDispatch: jest.fn(),
  useAppSelector: jest.fn(),
}));

jest.mock('@/theme/useTailwind', () => ({
  useTailwind: () => ({
    style: (...args: unknown[]) => args,
    color: () => '#000',
  }),
}));

jest.mock('@/utils', () => ({
  useHaptic: () => jest.fn(),
}));

jest.mock('@/utils/toastUtils', () => ({
  showToast: jest.fn(),
}));

jest.mock('@/i18n', () => ({
  t: (key: string) => key,
}));

jest.mock('@/navigation/split/PaneHeader', () => ({
  PaneHeader: () => null,
}));

jest.mock('@/screens/search/components/header/IOSSearchField', () => ({
  IOSSearchField: () => null,
}));

jest.mock('@/components-next', () => ({
  Avatar: () => null,
  Icon: () => null,
}));

jest.mock('@/components-next/side-toolbar/GlassCircleButton', () => ({
  GlassCircleButton: () => null,
}));

jest.mock('@/components-next/side-toolbar/GlassPillButton', () => ({
  GlassPillButton: () => null,
}));

jest.mock('@/svg-icons', () => ({
  CloseIcon: () => null,
  TickIcon: () => null,
}));

const userWith = (account: Record<string, unknown> = {}) => ({
  account_id: 7,
  accounts: [{ id: 7, role: 'agent', permissions: [], ...account }],
});

const PLAIN_INBOX = { id: 1 };
const COMMERCIAL_INBOX = {
  id: 1,
  automacoesComerciais: { enabled: true, botoes: { enabled: true } },
};

describe('BulkPickerScreen', () => {
  let inboxes: unknown[] = [];

  const dispatch = jest.fn();
  const navigation = { goBack: jest.fn(), navigate: jest.fn() };

  beforeEach(() => {
    jest.useFakeTimers();
    inboxes = [PLAIN_INBOX];
    jest.clearAllMocks();
    (useAppDispatch as unknown as jest.Mock).mockReturnValue(dispatch);
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  it('initializes common labels as checked and toggles remove/add when pressed', () => {
    const labels = [
      { id: 1, title: 'sales', color: '#ff0000' },
      { id: 2, title: 'support', color: '#00ff00' },
    ];
    const selectedConversations = [
      { id: 10, labels: ['sales'] },
      { id: 20, labels: ['sales'] },
    ];
    const entities = {
      10: { id: 10, labels: ['sales'] },
      20: { id: 20, labels: ['sales'] },
    };

    (useAppSelector as unknown as jest.Mock).mockImplementation((selector: unknown) => {
      if (selector === selectAllInboxes) return inboxes;
      if (selector === selectUser) return userWith();
      if (selector === selectSelectedIds) return [10, 20];
      if (selector === selectSelectedInboxes) return [1];
      if (selector === selectSelectedConversations) return selectedConversations;
      if (selector === selectConversationsState) return { entities };
      return labels;
    });

    const route = { params: { kind: 'label' as const } };
    let renderer: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <BulkPickerScreen route={route as never} navigation={navigation as never} />,
      );
    });

    const flatList = renderer!.root.findByType(FlatList);
    const data = flatList.props.data;
    expect(data.length).toBe(2);

    // First label is 'sales', which is common to both conversations -> should be checked
    expect(data[0].title).toBe('sales');
    expect(data[0].checked).toBe(true);

    // Second label is 'support' -> should be unchecked
    expect(data[1].title).toBe('support');
    expect(data[1].checked).toBe(false);

    // Pressing 'sales' (already checked) should dispatch remove action and update checked state
    act(() => {
      data[0].onPress();
    });

    expect(dispatch).toHaveBeenCalledWith(
      conversationActions.bulkAction({
        type: 'Conversation',
        ids: [10, 20],
        labels: { remove: ['sales'] },
      }),
    );

    // Re-check updated data from flatList
    const updatedDataAfterRemove = flatList.props.data;
    expect(updatedDataAfterRemove[0].checked).toBe(false);

    // Pressing 'support' (unchecked) should dispatch add action and update checked state
    act(() => {
      updatedDataAfterRemove[1].onPress();
    });

    expect(dispatch).toHaveBeenCalledWith(
      conversationActions.bulkAction({
        type: 'Conversation',
        ids: [10, 20],
        labels: { add: ['support'] },
      }),
    );

    const updatedDataAfterAdd = flatList.props.data;
    expect(updatedDataAfterAdd[1].checked).toBe(true);
  });

  it('assigns agent and navigates back when kind is assign', async () => {
    const agents = [{ id: 42, name: 'Agent Smith', thumbnail: null }];
    (useAppSelector as unknown as jest.Mock).mockImplementation((selector: unknown) => {
      if (selector === selectAllInboxes) return inboxes;
      if (selector === selectUser) return userWith();
      if (selector === selectSelectedIds) return [10];
      if (selector === selectSelectedInboxes) return [1];
      if (selector === selectSelectedConversations) return [{ id: 10, inboxId: 1 }];
      if (selector === selectConversationsState) return { entities: { 10: { id: 10 } } };
      return agents;
    });

    const route = { params: { kind: 'assign' as const } };
    let renderer: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <BulkPickerScreen route={route as never} navigation={navigation as never} />,
      );
    });

    const flatList = renderer!.root.findByType(FlatList);
    const data = flatList.props.data;
    expect(data.length).toBe(1);
    expect(data[0].title).toBe('Agent Smith');

    await act(async () => {
      await data[0].onPress();
    });

    expect(dispatch).toHaveBeenCalledWith(
      conversationActions.bulkAction({
        type: 'Conversation',
        ids: [10],
        fields: { assignee_id: 42 },
      }),
    );
    expect(navigation.goBack).toHaveBeenCalled();
  });

  const renderPicker = (
    kind: 'assign' | 'label',
    items: unknown[],
    account?: Record<string, unknown>,
  ) => {
    const user = userWith(account);
    (useAppSelector as unknown as jest.Mock).mockImplementation((selector: unknown) => {
      if (selector === selectAllInboxes) return inboxes;
      if (selector === selectUser) return user;
      if (selector === selectSelectedIds) return [10];
      if (selector === selectSelectedInboxes) return [1];
      if (selector === selectSelectedConversations) return [{ id: 10, labels: ['arqos'] }];
      if (selector === selectConversationsState) return { entities: {} };
      return items;
    });
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <BulkPickerScreen route={{ params: { kind } } as never} navigation={navigation as never} />,
      );
    });
    return renderer.root.findByType(FlatList).props.data;
  };

  it('leaves out the status and line labels only in a commercial inbox', () => {
    const titles = () =>
      renderPicker('label', [
        { id: 1, title: 'descartado', color: '#000' },
        { id: 2, title: 'vip', color: '#000' },
        { id: 3, title: 'arqos', color: '#000' },
      ]).map((row: { title: string }) => row.title);
    expect(titles()).toEqual(['descartado', 'vip', 'arqos']);
    inboxes = [COMMERCIAL_INBOX];
    expect(titles()).toEqual(['vip']);
  });

  it('claims no success and stays open when the assignment fails', async () => {
    dispatch.mockResolvedValue({ type: 'rejected' });
    const rows = renderPicker('assign', [{ id: 42, name: 'Ana' }]);
    await act(async () => {
      await rows[0].onPress();
    });
    dispatch.mockReset();
    expect(conversationActions.bulkAction).toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  it.each(['label', 'assign'] as const)(
    'changes nothing for a custom role without the %s permission',
    async kind => {
      const rows = renderPicker(kind, [{ id: 2, title: 'vip', name: 'Ana' }], {
        custom_role_id: 3,
      });
      await act(async () => {
        await rows[0].onPress();
      });
      expect(conversationActions.bulkAction).not.toHaveBeenCalled();
      expect(showToast).toHaveBeenCalledWith({ message: 'ERRORS.NOT_ALLOWED' });
    },
  );
});
