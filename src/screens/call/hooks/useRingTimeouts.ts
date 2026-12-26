import { useEffect, useRef } from 'react';

import { useAppDispatch, useAppSelector } from '@/hooks';
import { store } from '@/store';
import { arqosCallActions } from '@/store/call/arqosCallActions';
import { isBeingAnswered } from '@/store/call/arqosCallEvents';
import {
  selectIncomingCalls,
  selectIsJoining,
  selectLocalCallSid,
} from '@/store/call/callSelectors';
import { removeCall } from '@/store/call/callSlice';
import type { LiveCall } from '@/store/call/callTypes';

import { RING_TIMEOUT_MS } from '../constants/ringTimeouts';

const deadlineOf = (call: LiveCall) => call.ringExpiresAt ?? call.addedAt + RING_TIMEOUT_MS;
// A new deadline gets a new timer.
const timerKey = (call: LiveCall) => `${call.callSid}@${deadlineOf(call)}`;

// Timeout dismissal does not reject server-side.
export const useRingTimeouts = () => {
  const dispatch = useAppDispatch();
  const incomingCalls = useAppSelector(selectIncomingCalls);
  const localCallSid = useAppSelector(selectLocalCallSid);
  const isJoining = useAppSelector(selectIsJoining);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  // Answer attempts defer local ring expiry.
  const expiredRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    const inbound = incomingCalls.filter(call => call.callDirection === 'inbound');
    const liveKeys = new Set(inbound.map(timerKey));

    inbound.forEach(call => {
      const key = timerKey(call);
      if (timers.has(key)) return;
      const remaining = Math.max(0, deadlineOf(call) - Date.now());
      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          if (isBeingAnswered(store.getState(), call.callSid)) {
            expiredRef.current.add(call.callSid);
            return;
          }
          dispatch(
            call.backend === 'arqos'
              ? arqosCallActions.expire(call.callSid)
              : removeCall(call.callSid),
          );
        }, remaining),
      );
    });

    timers.forEach((timer, key) => {
      if (!liveKeys.has(key)) {
        clearTimeout(timer);
        timers.delete(key);
      }
    });
  }, [incomingCalls, dispatch]);

  useEffect(() => {
    const expired = expiredRef.current;
    expired.forEach(callSid => {
      if (isBeingAnswered(store.getState(), callSid)) return;
      expired.delete(callSid);
      const call = incomingCalls.find(entry => entry.callSid === callSid);
      if (call && !call.isActive) dispatch(removeCall(callSid));
    });
  }, [localCallSid, isJoining, incomingCalls, dispatch]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach(timer => clearTimeout(timer));
      timers.clear();
    };
  }, []);
};
