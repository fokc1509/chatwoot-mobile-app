import NetInfo from '@react-native-community/netinfo';

/** The type and whether it is online, only: NetInfo's details hold addresses. */
export type NetworkState = { type: string; isOnline: boolean };

const UNKNOWN = 'unknown';

/**
 * Follows the phone's network; returns how to stop. The first call has no `before`; later ones
 * come only when either field changed. A type that is not known, or becomes known, is no change.
 */
export const watchNetwork = (
  listener: (now: NetworkState, before: NetworkState | null) => void,
): (() => void) => {
  let last: NetworkState | null = null;
  let isStopped = false;
  const unsubscribe = NetInfo.addEventListener(({ type, isConnected }) => {
    // The first report may come after the end.
    if (isStopped) return;
    const before = last;
    // Android reports a network that it does not recognise as unknown and not connected.
    const isOnline = isConnected !== false || type === UNKNOWN;
    const isSameOnline = before?.isOnline === isOnline;
    const now = { type: type === UNKNOWN && before && isSameOnline ? before.type : type, isOnline };
    last = now;
    const isSameType = before?.type === UNKNOWN || before?.type === now.type;
    if (before && isSameOnline && isSameType) return;
    listener(now, before);
  });
  return () => {
    isStopped = true;
    unsubscribe();
  };
};
