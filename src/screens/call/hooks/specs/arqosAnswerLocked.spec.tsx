import React from 'react';
import { act, create } from 'react-test-renderer';

import { systemCall } from '@/services/voice/systemCall';
import type { LiveCall } from '@/store/call/callTypes';
import { showToast } from '@/utils/toastUtils';

import { useCallActions } from '../useCallActions';

jest.mock('@/store', () => ({ store: {} }));
jest.mock('@/store/call/callActions', () => ({ callActions: {} }));
jest.mock('@/services/voice/systemCall', () => ({ systemCall: { answer: jest.fn() } }));
jest.mock('@/utils', () => ({ useHaptic: () => undefined }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('react-native-permissions', () => ({ openSettings: jest.fn() }));

const tapAnswer = async (backend: LiveCall['backend'], status: string) => {
  (systemCall.answer as jest.Mock).mockResolvedValueOnce({ status });
  const call: LiveCall = {
    callSid: 'wacid.1',
    backend,
    callDirection: 'inbound',
    isActive: false,
    addedAt: 1,
  };
  let answer!: () => Promise<void>;
  const Host = () => {
    ({ answer } = useCallActions(call, false));
    return null;
  };
  await act(async () => {
    create(<Host />);
  });
  await act(() => answer());
};

beforeEach(() => jest.clearAllMocks());

test('asks to wait when an Arqos call is answered during another answer', async () => {
  await tapAnswer('arqos', 'locked');
  expect((showToast as jest.Mock).mock.calls).toEqual([
    [{ message: 'CONVERSATION.CALLS.ARQOS.ANSWER_LOCKED' }],
  ]);
});

test.each([
  ['arqos', 'joined'],
  ['arqos', 'requested'],
  // The Arqos join has already told the user.
  ['arqos', 'already_ended'],
  ['arqos', 'answered_elsewhere'],
  [undefined, 'locked'],
] as const)('says nothing for backend %s and status %s', async (backend, status) => {
  await tapAnswer(backend, status);
  expect(showToast).not.toHaveBeenCalled();
});
