import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { store } from '@/store';
import {
  addCall,
  clearLocalCall,
  markLocalCall,
  setCallActive,
  setIsJoining,
} from '@/store/call/callSlice';

import { useRingTimeouts } from '../useRingTimeouts';

jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const auth = (state = { user: { id: 1, account_id: 1, accounts: [] } }) => state;
  const reducer = combineReducers({ calls, auth });
  return {
    store: configureStore({
      reducer: (state: unknown, action: { type: string }) =>
        reducer(action.type === 'test/reset' ? undefined : state, action),
    }),
  };
});

jest.mock('@/hooks', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useSyncExternalStore } = require('react');
  const { store: calls } = require('@/store');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    useAppDispatch: () => calls.dispatch,
    useAppSelector: (selector: (state: unknown) => unknown) =>
      useSyncExternalStore(calls.subscribe, () => selector(calls.getState())),
  };
});

const Host = () => {
  useRingTimeouts();
  return null;
};

const sids = () => store.getState().calls.calls.map(call => call.callSid);
const pass = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });
const run = (...actions: Parameters<typeof store.dispatch>[0][]) =>
  act(async () => {
    actions.forEach(action => store.dispatch(action));
  });
const arqosCall = (seconds: number) =>
  addCall({
    callSid: 'arqos',
    backend: 'arqos',
    provider: 'whatsapp',
    callDirection: 'inbound',
    ringExpiresAt: Date.now() + seconds * 1000,
  });

let host: ReactTestRenderer;

beforeEach(async () => {
  jest.useFakeTimers();
  store.dispatch({ type: 'test/reset' });
  await act(async () => {
    host = create(<Host />);
  });
});
afterEach(async () => {
  await act(async () => host.unmount());
  jest.useRealTimers();
});

test('an Arqos call stops ringing at its own deadline, the others after 60 seconds', async () => {
  await run(
    arqosCall(15),
    addCall({ callSid: 'upstream', provider: 'whatsapp', callDirection: 'inbound' }),
  );
  await pass(14_000);
  expect(sids()).toEqual(['upstream', 'arqos']);
  await pass(1_000);
  expect(sids()).toEqual(['upstream']);
  await pass(44_000);
  expect(sids()).toEqual(['upstream']);
  await pass(1_000);
  expect(sids()).toEqual([]);
});

test('a refreshed deadline replaces the previous one', async () => {
  await run(arqosCall(5));
  await pass(3_000);
  await run(arqosCall(15));
  await pass(14_000);
  expect(sids()).toEqual(['arqos']);
  await pass(1_000);
  expect(sids()).toEqual([]);
});

test('the deadline does not remove a call from the tap on, only after a failed answer', async () => {
  await run(arqosCall(5));
  // Answering releases the previous call before taking the media.
  await run(setIsJoining('arqos'));
  await pass(5_000);
  await run(addCall({ callSid: 'other', provider: 'whatsapp', callDirection: 'inbound' }));
  expect(sids()).toEqual(['other', 'arqos']);
  await run(markLocalCall('arqos'));
  expect(sids()).toEqual(['other', 'arqos']);
  await run(clearLocalCall('arqos'));
  await run(setIsJoining(false));
  expect(sids()).toEqual(['other']);
});

test('the deadline does not touch an answered call', async () => {
  await run(arqosCall(5), setIsJoining('arqos'), markLocalCall('arqos'));
  await pass(5_000);
  await run(setCallActive('arqos'), setIsJoining(false));
  await pass(60_000);
  expect(sids()).toEqual(['arqos']);
});

test('a call the user made has no deadline here', async () => {
  await run(
    addCall({
      callSid: 'made',
      backend: 'arqos',
      provider: 'whatsapp',
      callDirection: 'outbound',
      ringExpiresAt: Date.now() + 1_000,
    }),
  );
  await pass(120_000);
  expect(sids()).toEqual(['made']);
});
