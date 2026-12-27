import { callEngine } from '@/services/voice/callEngine';
import type { RootState } from '@/store';

import { selectAudioRoute, selectIsSpeakerOn } from './callSelectors';

const POLL_MS = 200;

/**
 * Closing a call's audio makes the phone leave the speaker, which reaches the store like a choice
 * of the user. Follows the route from before that; the returned function stops, and tells whether
 * the speaker must be turned on again. The user's are only a second change of route, and any route
 * asked for through the app.
 */
export const followSpeaker = (getState: () => RootState) => {
  const wasOn = selectIsSpeakerOn(getState());
  const requests = callEngine.routeRequests();
  let fallback: string | undefined;
  let isChosen = false;
  const look = () => {
    const { current } = selectAudioRoute(getState());
    if (!fallback && current === 'speaker') return;
    fallback ??= current;
    if (current !== fallback) isChosen = true;
  };
  const timer = setInterval(look, POLL_MS);
  return () => {
    clearInterval(timer);
    look();
    return wasOn && !!fallback && !isChosen && callEngine.routeRequests() === requests;
  };
};
