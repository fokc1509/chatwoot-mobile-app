import React from 'react';
import { act, create } from 'react-test-renderer';

import { INBOX_TYPES } from '@/constants';
import { settingsActions } from '@/store/settings/settingsActions';

import { useVoipTokenRegistration } from '../useVoipTokenRegistration';

let mockState: { inboxes?: unknown; auth?: unknown; arqosConverters?: object } = {};
let mockServerSupportsVoip = true;

jest.mock('@/store', () => ({ store: { getState: () => mockState } }));
jest.mock('@/hooks', () => ({
  useAppDispatch: () => () => ({ unwrap: () => Promise.resolve() }),
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockState),
}));
jest.mock('@/store/settings/settingsSelectors', () => ({ selectChatwootVersion: () => '4.0.0' }));
jest.mock('@/store/settings/settingsActions', () => ({
  settingsActions: { saveVoipToken: jest.fn() },
}));
jest.mock('@/services/voice/systemCall', () => ({ systemCall: { isAvailable: () => true } }));
jest.mock('@/services/voice/chatwootCalls', () => ({
  addVoipTokenListener: () => ({ remove: () => {} }),
  getVoipToken: () => 'voip-token',
}));
jest.mock('@/utils/serverUtils', () => ({ supportsVoipPush: () => mockServerSupportsVoip }));

const ARQOS_INBOX = {
  channelType: INBOX_TYPES.API,
  callingEnabled: true,
  whatsappCallingConfig: { provider: 'meta' },
};
const WZZ_INBOX = { ...ARQOS_INBOX, whatsappCallingConfig: { provider: 'wzz' } };
const UPSTREAM_INBOX = { channelType: INBOX_TYPES.WHATSAPP, voiceEnabled: true };
const PLAIN_INBOX = { channelType: INBOX_TYPES.API };

const Host = () => {
  useVoipTokenRegistration();
  return null;
};

test.each<[string, object, boolean, number, object?]>([
  ['an Arqos Meta inbox', ARQOS_INBOX, true, 1],
  ['an Arqos Meta inbox on a server without upstream VoIP push', ARQOS_INBOX, false, 1],
  ['an upstream calling inbox', UPSTREAM_INBOX, true, 1],
  ['an upstream calling inbox on a server without VoIP push', UPSTREAM_INBOX, false, 0],
  ['an Arqos wzz inbox with converter', WZZ_INBOX, false, 1, { '1:7': true }],
  ['an Arqos wzz inbox without converter', WZZ_INBOX, false, 1, { '1:7': false }],
  ['an Arqos wzz inbox not asked about yet', WZZ_INBOX, false, 1],
  ['an Arqos wzz inbox switched off', { ...WZZ_INBOX, callingEnabled: false }, true, 0],
  ['no calling inbox', PLAIN_INBOX, true, 0],
])('%s', async (_name, inbox, serverSupportsVoip, registrations, arqosConverters = {}) => {
  jest.clearAllMocks();
  mockServerSupportsVoip = serverSupportsVoip;
  mockState = {
    inboxes: { ids: [7], entities: { 7: { id: 7, ...inbox } } },
    auth: { user: { id: 1, account_id: 1 } },
    arqosConverters,
  };
  await act(async () => {
    create(<Host />);
  });
  expect(settingsActions.saveVoipToken).toHaveBeenCalledTimes(registrations);
});
