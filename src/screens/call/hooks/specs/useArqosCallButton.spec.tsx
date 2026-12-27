import React from 'react';
import { act, create } from 'react-test-renderer';

import { arqosOutboundActions } from '@/store/call/arqosOutboundActions';
import { subscribeToCallChoices, type CallChoiceBox } from '@/utils/callChoiceEvents';

import { useArqosCallButton } from '../useArqosCallButton';

const mockDispatch: jest.Mock = jest.fn(action =>
  typeof action === 'function' ? action(mockDispatch, () => mockState) : action,
);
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
  arqosOutboundActions: { start: jest.fn() },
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

const start = arqosOutboundActions.start as unknown as jest.Mock;
beforeEach(() => {
  jest.clearAllMocks();
  start.mockReset().mockReturnValue({ unwrap: async () => 'ringing' });
});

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
  expect(arqosOutboundActions.start).toHaveBeenCalledTimes(1);
});

test('asks what to do when the server offers the alternate line', async () => {
  const boxes: CallChoiceBox[] = [];
  const unsubscribe = subscribeToCallChoices(({ box, settle }) => {
    boxes.push(box);
    settle('cancel');
  });
  start.mockReturnValue({
    unwrap: async () => ({
      status: 'alternate_offered',
      reason: 'permission_required',
      alternate: { line: 'secondary', provider: 'wzz' },
    }),
  });
  const button = await render(42);
  await act(async () => button.call());
  expect(boxes).toEqual([{ kind: 'permission', alternateProvider: 'wzz' }]);
  expect(start).toHaveBeenCalledTimes(1);
  unsubscribe();
});

test('is hidden and calls nobody without a conversation', async () => {
  const button = await render(undefined);
  expect(button.isVisible).toBe(false);
  button.call();
  expect(mockDispatch).not.toHaveBeenCalled();
});
