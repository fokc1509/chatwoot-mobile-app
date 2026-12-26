import React from 'react';
import { act, create } from 'react-test-renderer';

import { INBOX_TYPES } from '@/constants';
import { callActions } from '@/store/call/callActions';
import { settingsActions } from '@/store/settings/settingsActions';

import { useRingingSync } from '../useRingingSync';
import { useVoipTokenRegistration } from '../useVoipTokenRegistration';

let mockState: { inboxes?: unknown } = {};

jest.mock('@/store', () => ({ store: { getState: () => mockState } }));
jest.mock('@/hooks', () => ({
  useAppDispatch: () => () => ({ unwrap: () => Promise.resolve({ ended: [] }) }),
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockState),
}));
jest.mock('@react-native-firebase/messaging', () => ({
  getMessaging: jest.fn(),
  onMessage: () => () => {},
}));
jest.mock('@/store/auth/authSelectors', () => ({ selectCurrentUserAccountId: () => 1 }));
jest.mock('@/store/settings/settingsSelectors', () => ({ selectChatwootVersion: () => '99.0.0' }));
jest.mock('@/store/settings/settingsActions', () => ({
  settingsActions: { saveVoipToken: jest.fn() },
}));
jest.mock('@/store/call/callActions', () => ({ callActions: { syncRingingCalls: jest.fn() } }));
jest.mock('@/services/voice/callSessionCore', () => ({ applyPendingCallAction: async () => {} }));
jest.mock('@/services/voice/systemCall', () => ({ systemCall: { isAvailable: () => true } }));
jest.mock('@/services/voice/chatwootCalls', () => ({
  addVoipTokenListener: () => ({ remove: () => {} }),
  getVoipToken: () => 'voip-token',
}));
jest.mock('@/utils/actionCable', () => ({ __esModule: true, default: {} }));
jest.mock('@/utils/serverUtils', () => ({ supportsVoipPush: () => true }));

const Host = () => {
  useRingingSync();
  useVoipTokenRegistration();
  return null;
};
const mountWith = async (inbox: Record<string, unknown>) => {
  mockState = { inboxes: { ids: [7], entities: { 7: { id: 7, ...inbox } } } };
  await act(async () => {
    create(<Host />);
  });
};

beforeEach(() => jest.clearAllMocks());

test('an Arqos Meta inbox registers no VoIP token and syncs no upstream calls', async () => {
  await mountWith({
    channelType: INBOX_TYPES.API,
    callingEnabled: true,
    whatsappCallingConfig: { provider: 'meta' },
  });
  expect(settingsActions.saveVoipToken).not.toHaveBeenCalled();
  expect(callActions.syncRingingCalls).not.toHaveBeenCalled();
});

// Proves that the test above would notice either of them.
test('an upstream calling inbox does both', async () => {
  await mountWith({ channelType: INBOX_TYPES.WHATSAPP, voiceEnabled: true });
  expect(settingsActions.saveVoipToken).toHaveBeenCalled();
  expect(callActions.syncRingingCalls).toHaveBeenCalled();
});
