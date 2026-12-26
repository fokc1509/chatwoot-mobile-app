import { getUniqueId } from 'react-native-device-info';

import { buildPushPayload } from '../pushUtils';

jest.mock('react-native-device-info', () => ({ getUniqueId: jest.fn() }));
jest.mock('../appIdentity', () => ({
  getAppIdentity: () => ({ appId: 'br.com.arqos.atendimento.dev' }),
}));

const readId = getUniqueId as jest.Mock;
const load = () => {
  let loaded!: typeof import('../subscriptionDeviceId');
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded = require('../subscriptionDeviceId');
  });
  return loaded.getSubscriptionDeviceId;
};

beforeEach(() => readId.mockReset().mockResolvedValue('device-1'));

it('is the string the fcm subscription registers', async () => {
  const payload = buildPushPayload({
    appId: 'br.com.arqos.atendimento.dev',
    deviceId: 'device-1',
  } as Parameters<typeof buildPushPayload>[0]);
  await expect(load()()).resolves.toBe('br.com.arqos.atendimento.dev:device-1');
  expect(payload.subscription_attributes.device_id).toBe('br.com.arqos.atendimento.dev:device-1');
});

it('reads the phone once, and again only after a failure', async () => {
  const { getUniqueId: read } = jest.requireMock('react-native-device-info');
  const get = load();
  read.mockRejectedValueOnce(new Error('unavailable'));
  await expect(get()).rejects.toThrow('unavailable');
  await get();
  await get();
  expect(read).toHaveBeenCalledTimes(2);
});
