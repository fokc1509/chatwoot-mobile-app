import { requestMultiple } from 'react-native-permissions';

import { INBOX_TYPES } from '@/constants';
import { store } from '@/store';
import type { Inbox } from '@/types/Inbox';

import { runCallReadiness } from '../callReadiness';

jest.mock('react-native-permissions', () => ({
  PERMISSIONS: { IOS: { MICROPHONE: 'ios.microphone' }, ANDROID: {} },
  requestMultiple: jest.fn(async () => ({})),
}));
jest.mock('@/store', () => ({ store: { getState: jest.fn() } }));

const withInboxes = (...inboxes: Partial<Inbox>[]) =>
  (store.getState as jest.Mock).mockReturnValue({
    inboxes: {
      ids: inboxes.map((_, index) => index),
      entities: Object.fromEntries(inboxes.map((inbox, index) => [index, inbox])),
    },
  });
const api = (provider: string, callingEnabled = true) =>
  ({
    channelType: INBOX_TYPES.API,
    callingEnabled,
    whatsappCallingConfig: { provider },
  }) as Partial<Inbox>;

beforeEach(() => jest.clearAllMocks());

test.each([
  ['an Arqos inbox that calls through Meta', api('meta')],
  [
    'an inbox with upstream calls',
    { channelType: INBOX_TYPES.WHATSAPP, voiceEnabled: true } as Partial<Inbox>,
  ],
])('asks for the microphone with %s', async (_, inbox) => {
  withInboxes({ channelType: INBOX_TYPES.API } as Partial<Inbox>, inbox);
  await runCallReadiness();
  expect(requestMultiple).toHaveBeenCalledWith(['ios.microphone']);
});

test.each([
  ['wzz', api('wzz')],
  ['Meta calls switched off', api('meta', false)],
])('does not ask with %s', async (_, inbox) => {
  withInboxes(inbox);
  await runCallReadiness();
  expect(requestMultiple).not.toHaveBeenCalled();
});
