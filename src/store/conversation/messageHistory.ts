import type { Message } from '@/types/Message';

import type { PendingMessage } from './conversationTypes';

/** Still being sent, or failed before it reached the server: until then its id is a uuid. */
export const isOnServer = ({ id }: Message | PendingMessage): boolean => typeof id === 'number';

/**
 * What stays of the loaded messages when the newest page arrives. All of them, when joining a page
 * that touches them. Otherwise there may be messages between the two that no page would ask for:
 * only what the page cannot have stays, which is the newer ones and those not on the server.
 */
export const heldBesideNewestPage = (
  held: Message[],
  page: Message[],
  history: 'replace' | 'join',
): Message[] => {
  if (!page.length) return held;
  const ids = page.map(({ id }) => id);
  // The oldest of the page, and not any of it: the socket may have brought the last ones already.
  const oldest = Math.min(...ids);
  if (history === 'join' && held.some(({ id }) => id === oldest)) return held;
  const newest = Math.max(...ids);
  return held.filter(message => !isOnServer(message) || message.id > newest);
};
