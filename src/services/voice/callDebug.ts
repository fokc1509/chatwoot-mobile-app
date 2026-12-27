import type { CallStats } from '@/services/voice/callStats';
import type { OfferOptions } from '@/services/voice/webrtcEngine';
import { getAppIdentity } from '@/utils/appIdentity';

let relayForced = false;
let lastStats: CallStats | null = null;
// Apart from the statistics, which start again when the call becomes active.
let reconnectsMs: number[] = [];

/** The app variant, not `__DEV__`: preview builds have the tools too. */
export const isCallDebugAvailable = () => getAppIdentity().isDev;

/** In memory only: off at every start of the app. */
export const setRelayForced = (forced: boolean) => {
  if (isCallDebugAvailable()) relayForced = forced;
};

export const isRelayForced = () => isCallDebugAvailable() && relayForced;

/** The options of every offer to the ZuckZap converter. */
export const wzzOfferOptions = (): OfferOptions => ({
  requireRelay: true,
  ...(isRelayForced() && { iceTransportPolicy: 'relay' as const }),
});

export const setLastCallStats = (stats: CallStats | null) => {
  if (isCallDebugAvailable()) lastStats = stats;
};

export const noteReconnect = (durationMs: number) => {
  if (isCallDebugAvailable()) reconnectsMs = [...reconnectsMs, durationMs];
};

/**
 * For every new engine session: a reconnect while ringing still counts, but not beside the figures
 * of the previous call.
 */
export const resetReconnects = () => {
  lastStats = null;
  reconnectsMs = [];
};

export const getLastCallStats = (): CallStats | null => {
  if (!isCallDebugAvailable()) return null;
  return reconnectsMs.length > 0 ? { ...lastStats, reconnectsMs } : lastStats;
};

/** For logout: nothing passes on to the next user. */
export const resetCallDebug = () => {
  relayForced = false;
  resetReconnects();
};
