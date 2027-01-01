import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { configureStore, type EnhancedStore } from '@reduxjs/toolkit';

import i18n from '@/i18n';
import arqosReconnect, { reconnectEnded, reconnectStarted } from '@/store/call/arqosReconnectSlice';
import type { LiveCall } from '@/store/call/callTypes';

import type { CallStatusFlags } from '../../utils/callStatusText';
import { useCallStatusText } from '../useCallStatusText';

let mockStore: EnhancedStore;
jest.mock('@/hooks', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) =>
    jest
      .requireActual<typeof React>('react')
      .useSyncExternalStore(mockStore.subscribe, () => selector(mockStore.getState())),
}));

const START = new Date('2026-12-26T12:00:00Z').getTime();

const wzz: LiveCall = {
  callSid: 'wzz-1',
  provider: 'whatsapp',
  backend: 'arqos',
  media: 'wzz',
  callDirection: 'inbound',
  isActive: true,
  addedAt: START,
  activeSince: START,
};
const meta: LiveCall = { ...wzz, callSid: 'wacid.1', media: undefined };

let tree: ReactTestRenderer | undefined;

const show = async (call: LiveCall, flags: CallStatusFlags = { isConnected: true }) => {
  mockStore = configureStore({ reducer: { arqosReconnect } });
  let text = '';
  const Host = () => {
    text = useCallStatusText(call, call.activeSince, flags);
    return null;
  };
  await act(async () => {
    tree = create(<Host />);
  });
  return {
    text: () => text,
    started: (callSid: string) =>
      act(async () => void mockStore.dispatch(reconnectStarted(callSid))),
    ended: () => act(async () => void mockStore.dispatch(reconnectEnded())),
  };
};

const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(START);
});

afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  jest.useRealTimers();
});

test('shows the reconnect of the call and keeps counting meanwhile', async () => {
  const status = await show(wzz);
  await pass(5000);
  expect(status.text()).toBe('00:05');

  await status.started('wzz-1');
  expect(status.text()).toBe('Reconectando… 00:05');
  await pass(3000);
  expect(status.text()).toBe('Reconectando… 00:08');

  await status.ended();
  expect(status.text()).toBe('00:08');
});

test('shows no timer while the placed call still rings', async () => {
  const ringing: LiveCall = {
    ...wzz,
    callDirection: 'outbound',
    isActive: false,
    activeSince: undefined,
  };
  const status = await show(ringing, { isConnected: false });
  await status.started('wzz-1');
  expect(status.text()).toBe('Reconectando…');
  await status.ended();
  expect(status.text()).toBe(i18n.t('CONVERSATION.VOICE_WIDGET.RINGING'));
});

test('a reconnect of another call changes nothing', async () => {
  const status = await show(wzz);
  await pass(5000);
  await status.started('wzz-2');
  expect(status.text()).toBe('00:05');
});

test.each<[string, CallStatusFlags, string]>([
  ['active', { isConnected: true }, '00:05'],
  ['on hold', { isConnected: true, isOnHold: true }, i18n.t('CONVERSATION.VOICE_WIDGET.ON_HOLD')],
])('a Meta call that is %s keeps its text', async (_, flags, expected) => {
  const status = await show(meta, flags);
  await pass(5000);
  expect(status.text()).toBe(expected);
  await status.started('wzz-1');
  expect(status.text()).toBe(expected);
});
