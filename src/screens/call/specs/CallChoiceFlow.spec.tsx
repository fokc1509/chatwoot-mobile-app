import React from 'react';
import { AppState, Modal, Platform, Text } from 'react-native';
import { configureStore } from '@reduxjs/toolkit';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import type { AppDispatch, RootState } from '@/store';
import { arqosAlternateFlow } from '@/store/call/arqosAlternateFlow';
import { arqosOutboundActions } from '@/store/call/arqosOutboundActions';

import { CallChoiceHost } from '../CallChoiceHost';

// The real host, box and flow; only the placement and the permission request are not.
let mockStore: ReturnType<typeof makeStore>;
jest.mock('@/i18n', () => ({
  __esModule: true,
  default: { t: (key: string) => key.replace(/.*\.ALTERNATE_/, '') },
}));
jest.mock('@/services/voice/callLogger', () => ({ callLogger: { debug: jest.fn() } }));
jest.mock('@/store/call/arqosOutboundActions', () => ({
  arqosOutboundActions: { start: jest.fn(), requestPermission: jest.fn() },
}));
jest.mock('@/theme/appearance', () => ({ useAppAppearance: () => 'light' }));
jest.mock('@/utils', () => ({
  useHaptic: () => undefined,
  useScaleAnimation: () => ({ handlers: {}, animatedStyle: {} }),
}));
jest.mock('react-native-reanimated', () => {
  const { Text: MockText, View } = jest.requireActual('react-native');
  return { __esModule: true, default: { Text: MockText, View } };
});
jest.mock('@lodev09/react-native-true-sheet', () => ({
  TrueSheet: { dismissAll: async () => {} },
}));
jest.mock('react-redux', () => ({ useStore: () => mockStore }));

const FREE = { calls: [], placingCall: null, isJoining: false };
const makeStore = () =>
  configureStore({
    reducer: (
      state: object = { auth: { user: { id: 1, account_id: 1 } }, calls: FREE },
      action: { type: string; state?: object },
    ) => (action.type === 'set' ? { ...state, ...action.state } : state),
  });
const PARAMS = { accountId: 1, conversationDisplayId: 42, inboxId: 7 };
const offer = (provider: 'meta' | 'wzz') => ({
  status: 'alternate_offered',
  reason: 'permission_required',
  alternate: { line: 'secondary', provider },
});
const start = arqosOutboundActions.start as unknown as jest.Mock;
const requestPermission = arqosOutboundActions.requestPermission as unknown as jest.Mock;
const answer = (value: unknown) => () => ({ unwrap: async () => value });

let tree: ReactTestRenderer;
let running: Promise<void>;
let appListeners: Set<(state: string) => void>;
let storeListeners: number;

const modals = () => tree.root.findAllByType(Modal);
const titles = () =>
  modals()
    .filter(({ props }) => props.visible)
    .map(modal => modal.findAllByType(Text)[0].props.children);
const appState = (next: 'active' | 'background') =>
  act(async () => {
    AppState.currentState = next;
    [...appListeners].forEach(listener => listener(next));
  });
const set = (calls: object) =>
  act(async () => void mockStore.dispatch({ type: 'set', state: { calls } }));
const press = (label: string) =>
  act(async () =>
    tree.root
      .findAll(node => typeof node.props.handlePress === 'function' && node.props.text === label)[0]
      .props.handlePress(),
  );
const shown = () => act(async () => modals()[0].props.onShow());
const dismissed = () => act(async () => modals()[0].props.onDismiss());
const tap = async (provider: 'meta' | 'wzz') => {
  start.mockImplementationOnce(() => answer(offer(provider)));
  await act(async () => {
    running = arqosAlternateFlow.run(
      mockStore.dispatch as unknown as AppDispatch,
      mockStore.getState as unknown as () => RootState,
      PARAMS,
    );
  });
  await shown();
};
const expectNoListeners = () => {
  expect(appListeners.size).toBe(0);
  expect(storeListeners).toBe(0);
};

beforeEach(async () => {
  jest.useFakeTimers();
  jest.replaceProperty(Platform, 'OS', 'ios');
  AppState.currentState = 'active';
  start.mockReset().mockImplementation(() => answer('ringing'));
  requestPermission.mockReset();
  mockStore = makeStore();
  storeListeners = 0;
  const subscribe = mockStore.subscribe.bind(mockStore);
  jest.spyOn(mockStore, 'subscribe').mockImplementation(listener => {
    const unsubscribe = subscribe(listener);
    storeListeners += 1;
    return () => {
      storeListeners -= 1;
      unsubscribe();
    };
  });
  appListeners = new Set();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    appListeners.add(listener as (state: string) => void);
    return { remove: () => appListeners.delete(listener as (state: string) => void) } as never;
  });
  await act(async () => {
    tree = create(<CallChoiceHost />);
  });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('goes from box 1 to box 2 to one call by the alternate, each once the last has closed', async () => {
  await tap('meta');
  expect(titles()).toEqual(['PERMISSION_TITLE']);
  await press('USE');
  expect(titles()).toEqual([]);
  await dismissed();
  expect(titles()).toEqual(['META_TITLE']);
  await shown();
  await press('CONTINUE');
  expect(start).toHaveBeenCalledTimes(1);
  await dismissed();
  await running;
  expect(start.mock.calls).toEqual([
    [PARAMS],
    [{ ...PARAMS, line: 'secondary', expectedProvider: 'meta' }],
  ]);
  expect(requestPermission).not.toHaveBeenCalled();
  expect(modals()).toEqual([]);
  expectNoListeners();
});

it.each([
  ['stays there', false],
  ['comes back before box 1 is gone', true],
])('sends nothing when the app leaves between the boxes and %s', async (_, isBack) => {
  await tap('meta');
  await press('USE');
  await appState('background');
  if (isBack) await appState('active');
  await dismissed();
  await running;
  expect(titles()).toEqual([]);
  expect(start).toHaveBeenCalledTimes(1);
  expect(requestPermission).not.toHaveBeenCalled();
  expectNoListeners();
});

describe('a slow permission request', () => {
  let resolve: (status: string) => void;
  beforeEach(async () => {
    requestPermission.mockImplementation(() =>
      answer(new Promise(onResolve => (resolve = onResolve))),
    );
    await tap('wzz');
    await press('ASK_PERMISSION');
  });

  it('keeps the box, then dials the primary once the box has closed', async () => {
    expect(titles()).toEqual(['PERMISSION_TITLE']);
    await act(async () => resolve('approved'));
    expect(start).toHaveBeenCalledTimes(1);
    await dismissed();
    await running;
    expect(start.mock.calls).toEqual([[PARAMS], [PARAMS]]);
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expectNoListeners();
  });

  it.each([
    [
      'the app left and came back',
      async () => {
        await appState('background');
        await appState('active');
      },
    ],
    [
      'a call came and ended',
      async () => {
        await set({ ...FREE, calls: [{ callSid: 'in', isActive: false }] });
        await set(FREE);
      },
    ],
  ])('never dials when %s meanwhile', async (_, interrupt) => {
    await interrupt();
    await dismissed();
    await act(async () => resolve('approved'));
    await running;
    expect(start).toHaveBeenCalledTimes(1);
    expect(titles()).toEqual([]);
    expectNoListeners();
  });
});
