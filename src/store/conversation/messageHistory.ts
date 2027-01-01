import type { Message } from '@/types/Message';

import type { PendingMessage } from './conversationTypes';

/** Still being sent, or failed before it reached the server: until then its id is a uuid. */
export const isOnServer = ({ id }: Message | PendingMessage): boolean => typeof id === 'number';

const newestId = (messages: Message[]): number =>
  Math.max(0, ...messages.filter(isOnServer).map(({ id }) => id));

/** How far the loaded messages are known to have none missing in the middle. */
export interface Continuity {
  /** The newest message when that was last certain; 0 when it never was. Null while it is certain. */
  mark: number | null;
  /** Interrupted again since the newest page was asked for. */
  interrupted: boolean;
}

/** The copy in memory may be days old, and the socket may have added the last messages to it. */
export const OPENED: Continuity = { mark: 0, interrupted: false };

/** From here on the socket may miss messages. */
export const interrupted = ({ mark }: Continuity, held: Message[]): Continuity => ({
  mark: mark ?? newestId(held),
  interrupted: true,
});

/** The newest page was asked for. Until it arrives, and if it fails, the mark stays. */
export const asked = ({ mark }: Continuity): Continuity => ({ mark, interrupted: false });

/** The newest page arrived. What came after it is missing if the socket was not there to bring it. */
export const answered = (
  { interrupted: again }: Continuity,
  page: Message[],
  socketUp: boolean,
): Continuity => ({ mark: again || !socketUp ? newestId(page) : null, interrupted: false });

export interface NewestPageRequest {
  mark: number;
  /** The loaded messages when it was asked for. */
  held: Message[];
}

/**
 * The loaded messages with the newest page. When it does not reach back to the mark there may be
 * messages between the two that no other page would ask for: it takes the place of the older ones.
 * What the page cannot have always stays: the newer ones and those not on the server.
 */
export const joinNewestPage = (
  held: Message[],
  page: Message[],
  { mark, held: heldBefore }: NewestPageRequest,
): Message[] => {
  if (!page.length) return held;
  const ids = new Set(page.map(({ id }) => id));
  const reachesMark = Math.min(...ids) <= mark;
  const newest = Math.max(...ids);

  // The socket may have changed a message after the page was read.
  const before = new Set(heldBefore);
  const changed = new Map(held.filter(one => !before.has(one)).map(one => [one.id, one]));

  const others = held.filter(({ id }) => !ids.has(id));
  const onServer = others.filter(isOnServer);
  return [
    ...(reachesMark ? onServer.filter(({ id }) => id < newest) : []),
    ...page.map(one => changed.get(one.id) ?? one),
    ...onServer.filter(({ id }) => id > newest),
    ...others.filter(one => !isOnServer(one)),
  ];
};
