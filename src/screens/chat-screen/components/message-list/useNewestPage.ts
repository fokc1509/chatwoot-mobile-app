import { useCallback, useEffect, useMemo, useRef } from 'react';
import { AppState } from 'react-native';

import { useAppDispatch } from '@/hooks';
import { conversationActions } from '@/store/conversation/conversationActions';
import { answered, asked, interrupted, OPENED } from '@/store/conversation/messageHistory';
import type { Message } from '@/types';
import { socketConnection } from '@/utils/socketConnection';

interface NewestPageOptions {
  /** Only in the new interface: no list of conversations refreshes the copies there. */
  enabled: boolean;
  conversationId: number;
  messages: Message[];
  /** A window opened from search does not go up to the newest messages. */
  inSearchWindow: boolean;
}

/**
 * Asks for the newest page of the chat so that no message is missing in the middle: on opening, on
 * return to the app and when the socket connects, one request at a time.
 */
export const useNewestPage = ({
  enabled,
  conversationId,
  messages,
  inSearchWindow,
}: NewestPageOptions) => {
  const dispatch = useAppDispatch();
  const continuity = useRef(OPENED);
  const request = useRef<{ abort: () => void } | undefined>(undefined);
  const current = useRef({ messages, inSearchWindow });
  current.current = { messages, inSearchWindow };

  const cancel = useCallback(() => {
    request.current?.abort();
    request.current = undefined;
  }, []);

  const load = useCallback(
    async (silent: boolean) => {
      // The answer of an older request would bring back a page that others no longer touch.
      cancel();
      continuity.current = asked(continuity.current);
      const newest = { mark: continuity.current.mark ?? 0, held: current.current.messages };
      const sent = dispatch(
        conversationActions.fetchPreviousMessages({ conversationId, silent, newest }),
      );
      request.current = sent;
      const result = await sent;
      if (request.current !== sent) return;
      request.current = undefined;
      if (conversationActions.fetchPreviousMessages.fulfilled.match(result)) {
        const page = result.payload.messages;
        continuity.current = answered(continuity.current, page, socketConnection.isUp());
      }
    },
    [cancel, conversationId, dispatch],
  );

  useEffect(() => {
    if (!enabled) return;
    const interrupt = () => {
      continuity.current = interrupted(continuity.current, current.current.messages);
    };
    const resume = () => {
      interrupt();
      if (!current.current.inSearchWindow) load(true);
    };

    let away = /inactive|background/.test(AppState.currentState);
    const subscription = AppState.addEventListener('change', status => {
      if (status !== 'active') {
        away = true;
        interrupt();
      } else if (away) {
        // Also with a screen of the lead on top: the chat is still there, under it.
        away = false;
        resume();
      }
    });
    const unsubscribe = socketConnection.subscribe(up => {
      // In background the return asks for it.
      if (up && AppState.currentState !== 'background') resume();
      else interrupt();
    });
    return () => {
      subscription.remove();
      unsubscribe();
    };
  }, [enabled, load]);

  return useMemo(
    () => ({
      /** The chat opened: what is loaded is a copy from before. */
      open: () => {
        continuity.current = OPENED;
        return load(false);
      },
      /** A window of the search is about to take the place of the copy. */
      openWindow: () => {
        cancel();
        continuity.current = asked(OPENED);
      },
      windowOpened: (page: Message[]) => {
        // It may end before the newest messages, and the socket brings only those after them.
        continuity.current = answered(continuity.current, page, false);
      },
      cancel,
    }),
    [cancel, load],
  );
};
