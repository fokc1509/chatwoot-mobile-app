import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useAppDispatch, useAppSelector } from '@/hooks';
import { arqosInterfaceActions } from '@/store/arqos-interface/arqosInterfaceActions';
import { interfaceKey } from '@/store/arqos-interface/arqosInterfaceSelectors';

const INTERVAL_MS = 60_000;

/**
 * Checks access to the new interface on mount, when the current account changes and when the app
 * returns to the foreground, at most once a minute for each user and account.
 */
export const useArqosInterfaceAccess = (): void => {
  const dispatch = useAppDispatch();
  const key = useAppSelector(interfaceKey);
  /** When each key was last asked about, while that request has not failed. */
  const askedAt = useRef(new Map<string, number>()).current;

  useEffect(() => {
    if (key === null) return;
    const check = async () => {
      const now = Date.now();
      const last = askedAt.get(key);
      // Below zero the clock was set back, and how long it was is not known.
      if (last !== undefined && now >= last && now - last < INTERVAL_MS) return;
      askedAt.set(key, now);
      const result = await dispatch(arqosInterfaceActions.checkAccess());
      const failed = arqosInterfaceActions.checkAccess.rejected.match(result);
      if (failed && askedAt.get(key) === now) askedAt.delete(key);
    };
    check();
    const subscription = AppState.addEventListener('change', status => {
      if (status === 'active') check();
    });
    return () => subscription.remove();
  }, [key, askedAt, dispatch]);
};
