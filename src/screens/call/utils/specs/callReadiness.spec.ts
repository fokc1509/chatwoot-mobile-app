import { requestMultiple } from 'react-native-permissions';

import { INBOX_TYPES } from '@/constants';
import { store } from '@/store';
import { probeConverters } from '@/store/call/arqosConverter';
import type { Inbox } from '@/types/Inbox';

import { runCallReadiness } from '../callReadiness';

jest.mock('react-native-permissions', () => ({
  PERMISSIONS: { IOS: { MICROPHONE: 'ios.microphone' }, ANDROID: {} },
  requestMultiple: jest.fn(async () => ({})),
}));
jest.mock('@/store', () => ({ store: { getState: jest.fn() } }));
jest.mock('@/store/call/arqosConverter', () => ({ probeConverters: jest.fn(async () => {}) }));

const stateOf = (inboxes: Partial<Inbox>[], arqosConverters: Record<string, boolean> = {}) => ({
  auth: { user: { id: 1, account_id: 1 } },
  arqosConverters,
  inboxes: {
    ids: inboxes.map((_, index) => index),
    entities: Object.fromEntries(inboxes.map((inbox, index) => [index, { id: index, ...inbox }])),
  },
});
const withInboxes = (...inboxes: Partial<Inbox>[]) =>
  (store.getState as jest.Mock).mockReturnValue(stateOf(inboxes));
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
  ['wzz whose converter stays unknown', api('wzz')],
  ['no calling', { channelType: INBOX_TYPES.API } as Partial<Inbox>],
  ['Meta calls switched off', api('meta', false)],
])('does not ask with %s', async (_, inbox) => {
  withInboxes(inbox);
  await runCallReadiness();
  expect(requestMultiple).not.toHaveBeenCalled();
});

test.each([
  ['with', true, 1],
  ['without', false, 0],
])('waits for the server to tell about a wzz inbox %s converter', async (_, enabled, requests) => {
  withInboxes(api('wzz'));
  let finish!: () => void;
  (probeConverters as jest.Mock).mockImplementationOnce(
    () => new Promise<void>(resolve => (finish = resolve)),
  );
  const readiness = runCallReadiness();
  await Promise.resolve();
  expect(probeConverters).toHaveBeenCalledWith(store);
  expect(requestMultiple).not.toHaveBeenCalled();
  (store.getState as jest.Mock).mockReturnValue(stateOf([api('wzz')], { '1:0': enabled }));
  finish();
  await readiness;
  expect(requestMultiple).toHaveBeenCalledTimes(requests);
});
