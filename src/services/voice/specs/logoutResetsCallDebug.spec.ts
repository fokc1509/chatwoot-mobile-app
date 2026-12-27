import { store } from '@/store';
import { getAppIdentity } from '@/utils/appIdentity';

import {
  getLastCallStats,
  isRelayForced,
  noteReconnect,
  resetCallDebug,
  setLastCallStats,
  setRelayForced,
} from '../callDebug';
import { attachCallSessionCore } from '../callSessionCore';

jest.mock('@/utils/appIdentity', () => ({ getAppIdentity: jest.fn(() => ({ isDev: true })) }));
jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  const conversations = require('@/store/conversation/conversationSlice').default;
  const inboxes = require('@/store/inbox/inboxSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const signedIn = { user: { id: 1, account_id: 1, accounts: [] } };
  const auth = (state: { user: unknown } = signedIn, action: { type: string }) =>
    action.type === 'auth/logout' ? { user: null } : state;
  return {
    store: configureStore({ reducer: combineReducers({ calls, conversations, inboxes, auth }) }),
  };
});
jest.mock('react-native-incall-manager', () => ({
  default: { setForceSpeakerphoneOn: jest.fn(), start: jest.fn(), stop: jest.fn() },
}));

test('logout turns the forced relay off and forgets the statistics', () => {
  resetCallDebug();
  const detach = attachCallSessionCore();
  setRelayForced(true);
  setLastCallStats({ rttMs: 45 });
  noteReconnect(1_800);
  store.dispatch({ type: 'test/anything' });
  expect(isRelayForced()).toBe(true);
  expect(getLastCallStats()).toEqual({ rttMs: 45, reconnectsMs: [1_800] });

  store.dispatch({ type: 'auth/logout' });
  expect(getAppIdentity().isDev).toBe(true);
  expect(isRelayForced()).toBe(false);
  expect(getLastCallStats()).toBeNull();
  detach();
});
