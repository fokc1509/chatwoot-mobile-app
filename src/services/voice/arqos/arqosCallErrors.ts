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

/**
 * The request failed without telling whether the server acted on it. Any 5xx but 500 comes from a
 * gateway (Cloudflare has its own, 520 to 530); 500 is the server's own refusal.
 */
export const isUnsettledRequest = (error: unknown): boolean => {
  const status = getHttpStatus(error);
  return status === undefined || (status > 500 && status < 600);
};

export type ArqosConnectErrorKind = 'forbidden' | 'session' | 'unsettled' | 'failed';

/** What a failed attempt to call a contact means; `unsettled`: the contact's phone may ring. */
export const classifyArqosConnectError = (error: unknown): ArqosConnectErrorKind => {
  if (isUnsettledRequest(error)) return 'unsettled';
  const kind = classifyArqosCallError(error);
  return kind === 'gone' ? 'failed' : kind;
};

export type ArqosRtcErrorKind =
  | 'gone'
  | 'rejected'
  | 'forbidden'
  | 'session'
  | 'unsettled'
  | 'failed';

/** What a failed request of a ZuckZap call means; `rejected`: ZuckZap or the converter refused. */
export const classifyArqosRtcError = (error: unknown): ArqosRtcErrorKind => {
  if (getHttpStatus(error) === 422) return 'rejected';
  if (isUnsettledRequest(error)) return 'unsettled';
  return classifyArqosCallError(error);
};

/** The text a 422 brings to show to the user. */
export const serverErrorText = (error: unknown): string | undefined => {
  if (getHttpStatus(error) !== 422) return undefined;
  const text = (error as { response?: { data?: { error?: unknown } | null } }).response?.data
    ?.error;
  return typeof text === 'string' ? text.trim() || undefined : undefined;
};
