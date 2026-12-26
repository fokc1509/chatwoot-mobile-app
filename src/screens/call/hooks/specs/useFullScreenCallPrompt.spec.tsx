import React from 'react';
import { AppState, Platform } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { shouldShowFullScreenPrompt, useFullScreenCallPrompt } from '../useFullScreenCallPrompt';

const mockNative = {
  canUseFullScreenIntent: jest.fn(() => false),
  openFullScreenIntentSettings: jest.fn(),
};
jest.mock('../../../../../modules/chatwoot-calls/src/ChatwootCallsModule', () => ({
  __esModule: true,
  get default() {
    return mockNative;
  },
}));

let mockState: unknown;
jest.mock('@/hooks', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockState),
}));

const withMetaCalling = (callingEnabled: boolean) => ({
  inboxes: {
    ids: [7],
    entities: { 7: { id: 7, callingEnabled, whatsappCallingConfig: { provider: 'meta' } } },
  },
});

const originalOS = Platform.OS;
let onAppState: ((status: string) => void) | undefined;
const removeListener = jest.fn();
let prompt: ReturnType<typeof useFullScreenCallPrompt>;
let renderer: ReactTestRenderer | undefined;

const Host = () => {
  prompt = useFullScreenCallPrompt();
  return null;
};
const mount = () =>
  act(async () => {
    renderer = create(<Host />);
  });
const unmount = () =>
  act(async () => {
    renderer?.unmount();
    renderer = undefined;
  });
const changeAppState = (status: string) => act(async () => onAppState?.(status));

beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'android';
  mockState = withMetaCalling(true);
  mockNative.canUseFullScreenIntent.mockReturnValue(false);
  onAppState = undefined;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    onAppState = listener as (status: string) => void;
    return { remove: removeListener } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});
afterEach(async () => {
  await unmount();
  Platform.OS = originalOS;
  jest.restoreAllMocks();
});

const denied = { platform: 'android', receivesCalls: true, isAllowed: false, isDismissed: false };

test.each([
  ['denied on Android', {}, true],
  ['another platform', { platform: 'ios' }, false],
  ['an account without Arqos calls', { receivesCalls: false }, false],
  ['already allowed', { isAllowed: true }, false],
  ['dismissed', { isDismissed: true }, false],
])('decision: %s', (_name, change, expected) => {
  expect(shouldShowFullScreenPrompt({ ...denied, ...change })).toBe(expected);
});

test('shows while the permission is denied and opens the settings', async () => {
  await mount();
  expect(prompt.isVisible).toBe(true);
  prompt.openSettings();
  expect(mockNative.openFullScreenIntentSettings).toHaveBeenCalledTimes(1);
});

test('disappears when the user comes back with the permission granted', async () => {
  await mount();
  mockNative.canUseFullScreenIntent.mockReturnValue(true);
  await changeAppState('background');
  expect(prompt.isVisible).toBe(true);
  await changeAppState('active');
  expect(prompt.isVisible).toBe(false);
});

test('appears when the permission is taken away while the app was in the background', async () => {
  mockNative.canUseFullScreenIntent.mockReturnValue(true);
  await mount();
  expect(prompt.isVisible).toBe(false);
  mockNative.canUseFullScreenIntent.mockReturnValue(false);
  await changeAppState('active');
  expect(prompt.isVisible).toBe(true);
});

test('stays dismissed on return to the foreground, but comes back on the next start', async () => {
  await mount();
  await act(async () => prompt.dismiss());
  expect(prompt.isVisible).toBe(false);
  await changeAppState('active');
  expect(prompt.isVisible).toBe(false);
  await unmount();
  await mount();
  expect(prompt.isVisible).toBe(true);
});

test('checks once the inboxes are known', async () => {
  mockState = { inboxes: { ids: [], entities: {} } };
  await mount();
  expect(prompt.isVisible).toBe(false);
  mockState = withMetaCalling(true);
  await act(async () => renderer?.update(<Host />));
  expect(prompt.isVisible).toBe(true);
});

test.each([
  ['iOS', 'ios', true],
  ['an account without Arqos calls', 'android', false],
])('does nothing on %s', async (_name, os, callingEnabled) => {
  Platform.OS = os as typeof Platform.OS;
  mockState = withMetaCalling(callingEnabled);
  await mount();
  expect(prompt.isVisible).toBe(false);
  expect(onAppState).toBeUndefined();
  expect(mockNative.canUseFullScreenIntent).not.toHaveBeenCalled();
});

test('stops listening when it unmounts', async () => {
  await mount();
  await unmount();
  expect(removeListener).toHaveBeenCalledTimes(1);
});

test.each([
  ['with converter', { '1:7': true }, true],
  ['without converter', { '1:7': false }, false],
  ['not asked about yet', {}, false],
])('a wzz inbox %s', async (_name, arqosConverters, expected) => {
  const inbox = { id: 7, callingEnabled: true, whatsappCallingConfig: { provider: 'wzz' } };
  mockState = {
    auth: { user: { id: 1, account_id: 1 } },
    inboxes: { ids: [7], entities: { 7: inbox } },
    arqosConverters,
  };
  await mount();
  expect(prompt.isVisible).toBe(expected);
});
