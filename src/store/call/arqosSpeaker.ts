import { callEngine } from '@/services/voice/callEngine';
import type { RootState } from '@/store';

import { selectAudioRoute, selectIsSpeakerOn } from './callSelectors';

const POLL_MS = 200;
// The store learns of a route asked for a while later.
const ROUTE_LAG_MS = 1_000;

/**
 * The last route asked for through the app, unless the store already showed it by `time`, or it was
 * made before `connection`, as in an earlier call.
 */
const requestSince = (time: number, connection: number) => {
  const request = callEngine.requestedRoute();
  if (!request || request.connection < connection) return undefined;
  return request.at > time - ROUTE_LAG_MS ? request : undefined;
};

/**
 * Whether the last route asked for since `time` (epoch ms), or just before it, is another one.
 * `connection` is the first `callEngine.connection()` that counts.
 */
export const hasLeftSpeakerSince = (time: number, connection: number): boolean => {
  const request = requestSince(time, connection);
  return !!request && request.route !== 'speaker';
};

/**
 * Closing a call's audio makes the phone leave the speaker, which reaches the store like a choice
 * of the user. Follows the route from before that; the returned function stops, and tells whether
 * the speaker must be turned on again. The user's are any route asked for through the app, from
 * which it follows anew, and a second change of route. Stopping again gives the first result.
 */
export const followSpeaker = (getState: () => RootState) => {
  let requests = callEngine.routeRequests();
  const recent = requestSince(Date.now(), callEngine.connection());
  let isWanted = recent ? recent.route === 'speaker' : selectIsSpeakerOn(getState());
  let wasOn = selectIsSpeakerOn(getState());
  let fallback: string | undefined;
  let isChosen = false;
  const look = () => {
    if (callEngine.routeRequests() !== requests) {
      requests = callEngine.routeRequests();
      isWanted = callEngine.requestedRoute()?.route === 'speaker';
      wasOn = false;
      fallback = undefined;
      isChosen = false;
    }
    const { current } = selectAudioRoute(getState());
    if (current === 'speaker') wasOn = true;
    if (!wasOn || (!fallback && current === 'speaker')) return;
    fallback ??= current;
    if (current !== fallback) isChosen = true;
  };
  const timer = setInterval(look, POLL_MS);
  const stop = () => {
    clearInterval(timer);
    look();
    if (!isWanted || isChosen || selectIsSpeakerOn(getState())) return false;
    // Not on yet, and no connection was closed since it was asked for: it is on its way.
    return wasOn || callEngine.requestedRoute()?.connection !== callEngine.connection();
  };
  let result: boolean | undefined;
  return () => (result ??= stop());
};
