import { getAppIdentity } from '@/utils/appIdentity';

import {
  getLastCallStats,
  isCallDebugAvailable,
  isRelayForced,
  noteReconnect,
  resetCallDebug,
  resetReconnects,
  setLastCallStats,
  setRelayForced,
  wzzOfferOptions,
} from '../callDebug';

jest.mock('@/utils/appIdentity', () => ({ getAppIdentity: jest.fn() }));

const useVariant = (isDev: boolean) => (getAppIdentity as jest.Mock).mockReturnValue({ isDev });

beforeEach(() => {
  useVariant(true);
  resetCallDebug();
});

describe('in the dev variant', () => {
  it('forces the relay only while the switch is on', () => {
    expect(isCallDebugAvailable()).toBe(true);
    expect(isRelayForced()).toBe(false);
    expect(wzzOfferOptions()).toEqual({ requireRelay: true });
    setRelayForced(true);
    expect(isRelayForced()).toBe(true);
    expect(wzzOfferOptions()).toEqual({ requireRelay: true, iceTransportPolicy: 'relay' });
    setRelayForced(false);
    expect(wzzOfferOptions()).toEqual({ requireRelay: true });
  });

  it('keeps the last statistics', () => {
    expect(getLastCallStats()).toBeNull();
    setLastCallStats({ rttMs: 45 });
    setLastCallStats({ rttMs: 50 });
    expect(getLastCallStats()).toEqual({ rttMs: 50 });
    setLastCallStats(null);
    expect(getLastCallStats()).toBeNull();
  });

  it('adds the reconnects to the statistics', () => {
    noteReconnect(1_800);
    expect(getLastCallStats()).toEqual({ reconnectsMs: [1_800] });
    setLastCallStats({ rttMs: 45 });
    noteReconnect(2_400);
    expect(getLastCallStats()).toEqual({ rttMs: 45, reconnectsMs: [1_800, 2_400] });
    // The first figures of a call that reconnected while ringing.
    setLastCallStats(null);
    expect(getLastCallStats()).toEqual({ reconnectsMs: [1_800, 2_400] });
  });

  it('forgets the previous call when a session starts', () => {
    setLastCallStats({ rttMs: 45 });
    noteReconnect(1_800);
    resetReconnects();
    expect(getLastCallStats()).toBeNull();
    // Of a call that never became active: not beside the figures of the previous one.
    noteReconnect(2_400);
    expect(getLastCallStats()).toEqual({ reconnectsMs: [2_400] });
  });

  it('forgets everything on a reset', () => {
    setRelayForced(true);
    setLastCallStats({ rttMs: 45 });
    noteReconnect(1_800);
    resetCallDebug();
    expect(isRelayForced()).toBe(false);
    expect(getLastCallStats()).toBeNull();
  });

  it('does not depend on a debug build', () => {
    const scope = globalThis as unknown as { __DEV__: boolean };
    scope.__DEV__ = false;
    try {
      expect(isCallDebugAvailable()).toBe(true);
    } finally {
      scope.__DEV__ = true;
    }
  });
});

describe('in the production variant', () => {
  it('is inert', () => {
    setLastCallStats({ rttMs: 45 });
    useVariant(false);
    setRelayForced(true);
    expect(isCallDebugAvailable()).toBe(false);
    expect(isRelayForced()).toBe(false);
    expect(wzzOfferOptions()).toEqual({ requireRelay: true });
    expect(getLastCallStats()).toBeNull();
    setLastCallStats({ rttMs: 99 });
    noteReconnect(1_800);
    useVariant(true);
    expect(isRelayForced()).toBe(false);
    expect(getLastCallStats()).toEqual({ rttMs: 45 });
  });
});
