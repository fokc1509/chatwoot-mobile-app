import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { showToast } from '@/utils/toastUtils';
import { UpdateTeam } from '../UpdateTeam';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('react-native', () =>
  Object.create(jest.requireActual('react-native'), {
    Pressable: { value: 'Pressable' },
    ScrollView: { value: 'ScrollView' },
  }),
);
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View', Text: 'Text' },
}));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
const mockDismiss = jest.fn();
jest.mock('@/context', () => ({
  useRefsContext: () => ({ actionsModalSheetRef: { current: { dismiss: mockDismiss } } }),
}));
jest.mock('@/components-next', () => ({ Avatar: 'Avatar', Icon: 'Icon', SearchBar: 'SearchBar' }));
jest.mock('@/svg-icons', () => ({ TickIcon: 'TickIcon' }));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/utils/analyticsUtils', () => ({ __esModule: true, default: { track: jest.fn() } }));
const mockDispatch = jest.fn();
jest.mock('@/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
}));
jest.mock('@/hooks/useRolePermission', () => ({ useRolePermission: () => true }));
jest.mock('@/store/conversation/conversationSelectedSlice', () => ({
  selectSelectedConversation: () => ({ id: 20, meta: { team: { id: 4 } } }),
}));
jest.mock('@/store/team/teamSelectors', () => ({
  selectLoading: () => false,
  filterTeams: () => [
    { id: 4, name: 'Vendas' },
    { id: 5, name: 'Suporte' },
  ],
}));
const mockAssign = jest.fn();
jest.mock('@/store/conversation/conversationActions', () => ({
  conversationActions: {
    assignConversation: Object.assign((payload: unknown) => mockAssign(payload), {
      rejected: { match: (action: { type: string }) => action.type === 'rejected' },
    }),
  },
}));

const pressTeam = async (index: number) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<UpdateTeam />);
  });
  const rows = renderer.root.findAll(node => (node.type as unknown) === 'Pressable');
  await act(async () => rows[index].props.onPress());
};

describe('UpdateTeam', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockResolvedValue({ type: 'fulfilled' });
  });

  it('sends 0 to take the current team off', async () => {
    await pressTeam(0);
    expect(mockAssign).toHaveBeenCalledWith({ conversationId: 20, teamId: 0 });
  });

  it('sends the id of another team', async () => {
    await pressTeam(1);
    expect(mockAssign).toHaveBeenCalledWith({ conversationId: 20, teamId: 5 });
    expect(showToast).toHaveBeenCalledWith({ message: 'CONVERSATION.TEAM_CHANGE' });
  });

  it('claims no success when the change is refused', async () => {
    mockDispatch.mockResolvedValue({ type: 'rejected' });
    await pressTeam(1);
    expect(showToast).not.toHaveBeenCalled();
    expect(mockDismiss).not.toHaveBeenCalled();
  });
});
