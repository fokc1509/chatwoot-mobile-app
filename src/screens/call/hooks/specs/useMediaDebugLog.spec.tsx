import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { getLastCallStats, noteReconnect, resetCallDebug } from '@/services/voice/callDebug';
import { webrtcEngine } from '@/services/voice/webrtcEngine';
import { getAppIdentity } from '@/utils/appIdentity';

import { useMediaDebugLog } from '../useMediaDebugLog';

let mockHasActiveCall = false;
jest.mock('@/hooks', () => ({ useAppSelector: () => mockHasActiveCall }));
jest.mock('@/utils/appIdentity', () => ({ getAppIdentity: jest.fn() }));
jest.mock('@/services/voice/chatwootCalls', () => ({ isNativeCallsAvailable: () => true }));
jest.mock('@/services/voice/webrtcEngine', () => ({
  webrtcEngine: { rawStats: jest.fn(), connectionReport: jest.fn() },
}));

const rawStats = webrtcEngine.rawStats as jest.Mock;
const connectionReport = webrtcEngine.connectionReport as jest.Mock;
const useVariant = (isDev: boolean) => (getAppIdentity as jest.Mock).mockReturnValue({ isDev });
const setDebugBuild = (isDebug: boolean) => {
  (globalThis as unknown as { __DEV__: boolean }).__DEV__ = isDebug;
};
const reportWith = (seconds: number) =>
  new Map<string, Record<string, unknown>>([
    [
      'P1',
      {
        type: 'candidate-pair',
        state: 'succeeded',
        nominated: true,
        localCandidateId: 'L1',
        currentRoundTripTime: seconds,
      },
    ],
    ['L1', { type: 'local-candidate', candidateType: 'relay', address: '203.0.113.7' }],
  ]);

const Host = () => {
  useMediaDebugLog();
  return null;
};
let tree: ReactTestRenderer;
const render = (hasActiveCall: boolean) => {
  mockHasActiveCall = hasActiveCall;
  return act(async () => {
    if (tree) tree.update(<Host />);
    else tree = create(<Host />);
  });
};
const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

let log: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  log = jest.spyOn(console, 'log').mockImplementation(() => {});
  useVariant(true);
  resetCallDebug();
  rawStats.mockResolvedValue(reportWith(0.045));
  connectionReport.mockResolvedValue({ ice: 'connected' });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  tree = undefined as unknown as ReactTestRenderer;
  setDebugBuild(true);
  log.mockRestore();
  jest.useRealTimers();
});

const STATS = { rttMs: 45, localCandidate: 'relay' };

it('reads every 5 s during a call of a preview build, and keeps the last values', async () => {
  setDebugBuild(false);
  await render(false);
  await pass(20_000);
  expect(rawStats).not.toHaveBeenCalled();

  await render(true);
  await pass(4_999);
  expect(rawStats).not.toHaveBeenCalled();
  await pass(1);
  expect(getLastCallStats()).toEqual(STATS);
  expect(log.mock.calls).toEqual([['[call] stats', JSON.stringify(STATS)]]);
  rawStats.mockResolvedValue(reportWith(0.05));
  await pass(5_000);
  expect(getLastCallStats()).toEqual({ ...STATS, rttMs: 50 });

  await render(false);
  await pass(20_000);
  expect(rawStats).toHaveBeenCalledTimes(2);
  expect(connectionReport).not.toHaveBeenCalled();
  expect(getLastCallStats()).toEqual({ ...STATS, rttMs: 50 });
});

it.each([
  ['there is no session', async () => null],
  ['the report is empty', async () => new Map()],
  ['the report fails', async () => Promise.reject(new Error('closed'))],
])('keeps the values it has when %s', async (_name, read) => {
  setDebugBuild(false);
  await render(true);
  await pass(5_000);
  rawStats.mockImplementation(read);
  await pass(5_000);
  expect(rawStats).toHaveBeenCalledTimes(2);
  expect(getLastCallStats()).toEqual(STATS);
  expect(log).toHaveBeenCalledTimes(1);
});

it('forgets the previous call when a new one starts', async () => {
  await render(true);
  await pass(5_000);
  await render(false);
  expect(getLastCallStats()).toEqual(STATS);
  await render(true);
  expect(getLastCallStats()).toBeNull();
});

it('logs the reconnects, those made while ringing included', async () => {
  noteReconnect(1_800);
  await render(true);
  noteReconnect(2_400);
  await pass(5_000);
  const stats = { ...STATS, reconnectsMs: [1_800, 2_400] };
  expect(log).toHaveBeenCalledWith('[call] stats', JSON.stringify(stats));
  expect(log.mock.calls.flat().join()).toContain('"reconnectsMs":[1800,2400]');
  expect(getLastCallStats()).toEqual(stats);
});

it('ignores a report that arrives after the call', async () => {
  let arrive!: (report: unknown) => void;
  rawStats.mockReturnValue(new Promise(resolve => (arrive = resolve)));
  await render(true);
  await pass(5_000);
  await render(false);
  await act(async () => arrive(reportWith(0.045)));
  expect(rawStats).toHaveBeenCalledTimes(1);
  expect(getLastCallStats()).toBeNull();
});

it.each([true, false])('reads nothing in production (debug build: %s)', async isDebug => {
  useVariant(false);
  setDebugBuild(isDebug);
  noteReconnect(1_800);
  await render(true);
  await pass(20_000);
  expect(rawStats).not.toHaveBeenCalled();
  expect(JSON.stringify(log.mock.calls)).not.toContain('[call] stats');
  // The log of debug builds stays.
  expect(connectionReport).toHaveBeenCalledTimes(isDebug ? 4 : 0);
});
