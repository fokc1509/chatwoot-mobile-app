import { configureStore } from '@reduxjs/toolkit';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { apiService } from '@/services/APIService';
import type { Message } from '@/types';
import { showToast } from '@/utils/toastUtils';

import { OptionsBubble } from '../../message-components/OptionsBubble';
import { ApprovalBanner } from '../ApprovalBanner';

// What the two places that answer with one tap show when the server refuses with a code and a
// sentence. Real actions and service; only the API is fake.
jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: { View } };
});
jest.mock('../AttendanceFlowHost', () => ({ useAttendanceFlow: () => ({ open: jest.fn() }) }));
jest.mock('../../message-components/MarkdownBubble', () => ({ MarkdownBubble: () => null }));

const mockStore = configureStore({ reducer: { auth: (state = { user: { id: 7 } }) => state } });
let mockNova = false;
jest.mock('@/store/arqos-interface/arqosInterfaceSelectors', () => ({
  selectNovaInterface: () => mockNova,
}));
jest.mock('@/store/conversation/conversationSelectors', () => ({
  selectConversationById: () => undefined,
}));
jest.mock('@/store/inbox/inboxSelectors', () => ({ selectInboxById: () => undefined }));
jest.mock('@/hooks', () => ({
  useAppDispatch: () => mockStore.dispatch,
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockStore.getState()),
}));

const PEDIDO = {
  estado: 'aprovacao_pendente',
  tipo: 'descarte',
  pode_aprovar: true,
  message_id: 42,
  opcoes: [{ label: 'Aprovar', value: 'aprovar' }],
};
const MENSAGEM = {
  id: 42,
  conversationId: 20,
  contentType: 'input_select',
  contentAttributes: { items: [{ title: 'Aprovar', value: 'aprovar' }] },
} as unknown as Message;

let tree: ReactTestRenderer;
const botao = () => tree.root.findAll(({ props }) => !!props.onPress)[0];
beforeEach(() => {
  jest.clearAllMocks();
  (apiService.get as jest.Mock).mockResolvedValue({ data: PEDIDO });
  (apiService.post as jest.Mock).mockRejectedValue({
    response: { status: 422, data: { error: 'codigo_novo', message: 'O lead já foi vendido.' } },
  });
});
afterEach(() => act(() => tree.unmount()));

describe.each([
  ['the options of a message', <OptionsBubble key="a" item={MENSAGEM} variant="private" />],
  ['the approval request', <ApprovalBanner key="b" conversationId={20} />],
])('%s', (_, elemento) => {
  it.each([
    ['the new interface shows the sentence', true, 'O lead já foi vendido.'],
    ['the old one shows what it always did', false, 'codigo_novo'],
  ])('%s', async (__, nova, aviso) => {
    mockNova = nova;
    await act(async () => {
      tree = create(elemento);
    });
    await act(async () => void botao().props.onPress());

    expect(apiService.post).toHaveBeenCalledTimes(1);
    expect((showToast as jest.Mock).mock.calls).toEqual([[{ message: aviso }]]);
  });
});
