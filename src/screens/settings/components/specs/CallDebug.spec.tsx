import React from 'react';
import { Switch, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import {
  isRelayForced,
  noteReconnect,
  resetCallDebug,
  setLastCallStats,
} from '@/services/voice/callDebug';
import { getAppIdentity } from '@/utils/appIdentity';

import { CallDebug } from '../CallDebug';

jest.mock('@/utils/appIdentity', () => ({ getAppIdentity: jest.fn() }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('@/theme/useTailwind', () => ({
  useTailwind: () => ({ style: () => ({}), color: () => '#000000' }),
}));

const useVariant = (isDev: boolean) => (getAppIdentity as jest.Mock).mockReturnValue({ isDev });
let tree: ReactTestRenderer;
const render = () =>
  act(() => {
    tree = create(<CallDebug />);
  });
const texts = () => tree.root.findAllByType(Text).map(({ props }) => props.children);
const key = (name: string) => `SETTINGS.CALL_DEBUG.${name}`;

beforeEach(() => {
  useVariant(true);
  resetCallDebug();
});
afterEach(() => act(() => tree.unmount()));

it('says that no call was measured', () => {
  render();
  expect(texts()).toEqual([key('TITLE'), key('FORCE_RELAY'), key('NO_DATA')]);
});

it('shows the last values', () => {
  setLastCallStats({
    rttMs: 45,
    lossPercent: 1.5,
    jitterMs: 12,
    localCandidate: 'relay',
    remoteCandidate: 'srflx',
    protocol: 'udp',
  });
  render();
  expect(texts().slice(2)).toEqual([
    key('RTT'),
    '45 ms',
    key('LOSS'),
    '1.5%',
    key('JITTER'),
    '12 ms',
    key('ROUTE'),
    'relay → srflx (udp)',
  ]);
});

it('tells how the relay is reached', () => {
  setLastCallStats({
    localCandidate: 'relay',
    remoteCandidate: 'srflx',
    protocol: 'udp',
    relayProtocol: 'tls',
  });
  render();
  expect(texts().pop()).toBe('relay/tls → srflx (udp)');
});

it('marks the values that are missing', () => {
  setLastCallStats({ lossPercent: 0 });
  render();
  expect(texts().filter((_, index) => index > 2 && index % 2 === 1)).toEqual(['–', '0%', '–', '–']);
});

it('shows the reconnects, also when nothing else was measured', () => {
  noteReconnect(1_800);
  noteReconnect(2_449);
  render();
  expect(texts().slice(-2)).toEqual([key('RECONNECTS'), '2 (1.8 s, 2.4 s)']);
  expect(texts()).not.toContain(key('NO_DATA'));
});

it('toggles the forced relay, and still shows it when opened again', () => {
  render();
  const toggle = () => tree.root.findByType(Switch).props;
  expect(toggle().value).toBe(false);
  act(() => toggle().onValueChange(true));
  expect(toggle().value).toBe(true);
  expect(isRelayForced()).toBe(true);
  act(() => tree.unmount());
  render();
  expect(toggle().value).toBe(true);
  act(() => toggle().onValueChange(false));
  expect(isRelayForced()).toBe(false);
});

it('renders nothing in the production variant', () => {
  setLastCallStats({ rttMs: 45 });
  useVariant(false);
  render();
  expect(tree.toJSON()).toBeNull();
});
