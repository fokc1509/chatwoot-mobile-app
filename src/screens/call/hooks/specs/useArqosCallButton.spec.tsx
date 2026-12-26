import React from 'react';
import { act, create } from 'react-test-renderer';

import { arqosOutboundActions } from '@/store/call/arqosOutboundActions';

import { useArqosCallButton } from '../useArqosCallButton';

const mockDispatch = jest.fn();
const mockState = {
  auth: { user: { id: 1, account_id: 1 } },
  inboxes: {
    ids: [7],
    entities: { 7: { id: 7, callingEnabled: true, whatsappCallingConfig: { provider: 'meta' } } },
  },
  conversations: {
    ids: [42],
    entities: {
      42: {
        id: 42,
        inboxId: 7,
        additionalAttributes: { callPermissionStatus: 'APPROVED' },
        meta: { sender: { name: 'Ana', phoneNumber: '+550000000000', thumbnail: 'ana.png' } },
      },
    },
  },
  calls: { calls: [], placingCall: null, isJoining: false },
  arqosPermissions: {},
};
jest.mock('@/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockState),
}));
jest.mock('@/store/call/arqosOutboundActions', () => ({
  arqosOutboundActions: { start: jest.fn(params => ({ type: 'start', params })) },
}));

const render = async (conversationId?: number) => {
  let button!: ReturnType<typeof useArqosCallButton>;
  const Host = () => {
    button = useArqosCallButton(conversationId);
    return null;
  };
  await act(async () => {
    create(<Host />);
  });
  return button;
};

beforeEach(() => jest.clearAllMocks());

test('calls the contact of the conversation', async () => {
  const button = await render(42);
  expect(button).toMatchObject({ isVisible: true, isBusy: false, isApproved: true });
  button.call();
  expect(arqosOutboundActions.start).toHaveBeenCalledWith({
    accountId: 1,
    conversationDisplayId: 42,
    inboxId: 7,
    caller: { name: 'Ana', phone: '+550000000000', avatar: 'ana.png' },
  });
  expect(mockDispatch).toHaveBeenCalledTimes(1);
});

test('is hidden and calls nobody without a conversation', async () => {
  const button = await render(undefined);
  expect(button.isVisible).toBe(false);
  button.call();
  expect(mockDispatch).not.toHaveBeenCalled();
});
