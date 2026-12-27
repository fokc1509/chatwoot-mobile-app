import { useEffect } from 'react';

import { useAppSelector } from '@/hooks';
import { selectHasActiveCall } from '@/store/call/callSelectors';
import {
  getLastCallStats,
  isCallDebugAvailable,
  setLastCallStats,
} from '@/services/voice/callDebug';
import { toCallStats } from '@/services/voice/callStats';
import { webrtcEngine } from '@/services/voice/webrtcEngine';
import { isNativeCallsAvailable } from '@/services/voice/chatwootCalls';

const REPORT_INTERVAL_MS = 5_000;

export const useMediaDebugLog = () => {
  const hasActiveCall = useAppSelector(selectHasActiveCall);

  useEffect(() => {
    if (__DEV__)
      console.log(`[call] native module ${isNativeCallsAvailable() ? 'available' : 'missing'}`);
  }, []);

  useEffect(() => {
    if (!__DEV__ || !hasActiveCall) return undefined;
    const timer = setInterval(() => {
      webrtcEngine
        .connectionReport()
        .then(report => console.log('[call] media', JSON.stringify(report)))
        .catch(() => {});
    }, REPORT_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [hasActiveCall]);

  useEffect(() => {
    if (!hasActiveCall || !isCallDebugAvailable()) return undefined;
    // A short call must not show the figures of the one before.
    setLastCallStats(null);
    let hasEnded = false;
    const timer = setInterval(() => {
      webrtcEngine
        .rawStats()
        .then(report => {
          if (hasEnded) return;
          const stats = report && toCallStats(report);
          // A connection that is closing reports nothing.
          if (!stats || Object.keys(stats).length === 0) return;
          setLastCallStats(stats);
          console.log('[call] stats', JSON.stringify(getLastCallStats()));
        })
        .catch(() => {});
    }, REPORT_INTERVAL_MS);
    return () => {
      hasEnded = true;
      clearInterval(timer);
    };
  }, [hasActiveCall]);
};
