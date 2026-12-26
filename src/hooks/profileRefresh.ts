import { AppState, AppStateStatus } from 'react-native';

import { authActions } from '@/store/auth/authActions';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Dispatch = (action: any) => unknown;

export const PROFILE_REFRESH_INTERVAL_MS = 60 * 1000;

/** True once a minute has passed, or when the device clock went back past the last refresh. */
export const shouldRefreshProfile = (lastRefreshAt: number, now: number): boolean =>
  now < lastRefreshAt || now - lastRefreshAt >= PROFILE_REFRESH_INTERVAL_MS;

/**
 * Refetches the profile whenever the app comes back to the foreground, so role permissions
 * changed on the server reach an app that was only suspended. The caller has just fetched it,
 * so the interval starts at the registration. Returns the unsubscribe function.
 */
export const registerProfileRefresh = (dispatch: Dispatch): (() => void) => {
  let lastRefreshAt = Date.now();
  const subscription = AppState.addEventListener('change', (status: AppStateStatus) => {
    const now = Date.now();
    if (status !== 'active' || !shouldRefreshProfile(lastRefreshAt, now)) return;
    lastRefreshAt = now;
    dispatch(authActions.refreshProfile());
  });
  return () => subscription.remove();
};
