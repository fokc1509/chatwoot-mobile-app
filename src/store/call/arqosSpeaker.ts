import { callEngine } from '@/services/voice/callEngine';
import type { RootState } from '@/store';

import { selectAudioRoute, selectIsSpeakerOn } from './callSelectors';

const POLL_MS = 200;

/**
 * Closing a call's audio makes the phone leave the speaker, which reaches the store like a choice
 * of the user. Follows the route from before that; the returned function stops, and tells whether
 * the speaker must be turned on again. The user's are any route asked for through the app, from
 * which it follows anew, and a second change of route.
 */
export const followSpeaker = (getState: () => RootState) => {
  let requests = callEngine.routeRequests();
  let isWanted = selectIsSpeakerOn(getState());
  // The store learns of a route asked for a while later.
  let wasOn = isWanted;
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
  return () => {
    clearInterval(timer);
    look();
    if (!isWanted || isChosen || selectIsSpeakerOn(getState())) return false;
    // Not on yet, and no connection was closed since it was asked for: it is on its way.
    return wasOn || callEngine.requestedRoute()?.connection !== callEngine.connection();
  };
};
