import { getHttpStatus } from '@/utils/httpUtils';
import { isExpiredSession, isPermissionDenied } from '@/utils/unauthorized';

export type ArqosCallErrorKind = 'gone' | 'forbidden' | 'session' | 'failed';

/** What a failed call request means to the broker. */
export const classifyArqosCallError = (error: unknown): ArqosCallErrorKind => {
  const status = getHttpStatus(error);
  // 409: already answered or ended. 404: no longer this user's turn.
  if (status === 409 || status === 404) return 'gone';
  if (isPermissionDenied(error)) return 'forbidden';
  if (isExpiredSession(error)) return 'session';
  return 'failed';
};
