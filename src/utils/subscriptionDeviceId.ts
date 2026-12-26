import { getUniqueId } from 'react-native-device-info';

import { getAppIdentity } from './appIdentity';

/** The app variants on one phone share its id, so each registers with its app id in front. */
export const toSubscriptionDeviceId = (appId: string, deviceId: string) => `${appId}:${deviceId}`;

let known: string | undefined;

/** The `device_id` of this app's push subscriptions. */
export const getSubscriptionDeviceId = async (): Promise<string> => {
  known ??= toSubscriptionDeviceId(getAppIdentity().appId, await getUniqueId());
  return known;
};
