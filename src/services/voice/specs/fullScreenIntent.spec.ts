import { Platform } from 'react-native';

import { canUseFullScreenIntent, openFullScreenIntentSettings } from '../chatwootCalls';

type Native = { canUseFullScreenIntent?: jest.Mock; openFullScreenIntentSettings?: jest.Mock };
let mockNative: Native | null;
jest.mock('../../../../modules/chatwoot-calls/src/ChatwootCallsModule', () => ({
  __esModule: true,
  get default() {
    return mockNative;
  },
}));

const originalOS = Platform.OS;
beforeEach(() => {
  mockNative = {
    canUseFullScreenIntent: jest.fn(() => false),
    openFullScreenIntentSettings: jest.fn(),
  };
});
afterEach(() => {
  Platform.OS = originalOS;
});

test('asks the native module on Android', () => {
  Platform.OS = 'android';
  expect(canUseFullScreenIntent()).toBe(false);
  openFullScreenIntentSettings();
  expect(mockNative?.openFullScreenIntentSettings).toHaveBeenCalledTimes(1);
});

test.each([
  ['a build without the functions', {}],
  ['no native module', null],
])('is allowed and does not throw with %s', (_name, native) => {
  Platform.OS = 'android';
  mockNative = native;
  expect(canUseFullScreenIntent()).toBe(true);
  expect(openFullScreenIntentSettings).not.toThrow();
});

test('never reaches the native module on iOS', () => {
  Platform.OS = 'ios';
  expect(canUseFullScreenIntent()).toBe(true);
  openFullScreenIntentSettings();
  expect(mockNative?.canUseFullScreenIntent).not.toHaveBeenCalled();
  expect(mockNative?.openFullScreenIntentSettings).not.toHaveBeenCalled();
});
