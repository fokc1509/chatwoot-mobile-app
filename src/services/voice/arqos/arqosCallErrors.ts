import { getHttpStatus, isCanceledError } from '@/utils/httpUtils';
import { isExpiredSession, isPermissionDenied } from '@/utils/unauthorized';

import type { AlternateOffer } from './arqosCallTypes';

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

/**
 * `isUnsettledRequest` for ZuckZap calls, which have a shorter list agreed with the server:
 * no response, 502 to 504, and Cloudflare's failures to get an answer from it (520 to 524).
 * A request canceled by an account switch is not one: its call is no longer handled here.
 */
export const isUnsettledRtcRequest = (error: unknown): boolean => {
  if (isCanceledError(error)) return false;
  const status = getHttpStatus(error);
  if (status === undefined) return true;
  return (status >= 502 && status <= 504) || (status >= 520 && status <= 524);
};

/**
 * What a failed request of a ZuckZap call means. `rejected` is a 422 only: after `accept` it asks
 * for a `terminate`, because ZuckZap may have answered the call all the same.
 * `unsettled` also covers local failures where nothing was sent, such as an unreadable device id.
 */
export const classifyArqosRtcError = (error: unknown): ArqosRtcErrorKind => {
  if (getHttpStatus(error) === 422) return 'rejected';
  if (isUnsettledRtcRequest(error)) return 'unsettled';
  return classifyArqosCallError(error);
};

type ErrorBody = { error?: unknown; code?: unknown; dialed?: unknown; alternate?: unknown };

/** The JSON body of a failed request; empty for a gateway's page or without a response. */
const errorBodyOf = (error: unknown): ErrorBody => {
  const data = (error as { response?: { data?: unknown } } | null | undefined)?.response?.data;
  return typeof data === 'object' && data !== null ? data : {};
};

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' ? value.trim() || undefined : undefined;

const errorTextOf = (error: unknown): string | undefined => textOf(errorBodyOf(error).error);

/** The text a 422 brings to show to the user. */
export const serverErrorText = (error: unknown): string | undefined =>
  getHttpStatus(error) === 422 ? errorTextOf(error) : undefined;

const MAX_NOTICE_LENGTH = 200;

const noticeTextOf = (error: unknown): string | undefined => {
  const text = errorTextOf(error);
  return text && text.length <= MAX_NOTICE_LENGTH ? text : undefined;
};

/**
 * The text of a ZuckZap `connect` that the server refused before dialing: 503 when all lines are
 * busy, 502 when the converter is down. Without a text, the 502 or 503 came from a gateway, and
 * the contact's phone may ring.
 */
export const notDialedText = (error: unknown): string | undefined => {
  const status = getHttpStatus(error);
  if (status !== 502 && status !== 503) return undefined;
  return noticeTextOf(error);
};

/** The offer in an answer of the server, or null when this app does not know its values. */
export const alternateOf = (value: unknown): AlternateOffer | null => {
  const { line, provider } = (value ?? {}) as { line?: unknown; provider?: unknown };
  if (line !== 'primary' && line !== 'secondary') return null;
  if (provider !== 'meta' && provider !== 'wzz') return null;
  return { line, provider };
};

/**
 * What the server tells about a request it refused. `text` comes with any `code`, and is only to be
 * shown for one the app does not know.
 */
export type ArqosPermissionFailure = { code?: string; text?: string };

export type ArqosConnectFailure = ArqosPermissionFailure & {
  // Null when it is not known: the contact's phone may ring.
  dialed: boolean | null;
  alternate: AlternateOffer | null;
};

/** Why `requestPermission` failed. */
export const permissionFailure = (error: unknown): ArqosPermissionFailure => ({
  code: textOf(errorBodyOf(error).code),
  text: noticeTextOf(error),
});

/** Why `connect` failed, and the line the server offers instead. */
export const connectFailure = (error: unknown): ArqosConnectFailure => {
  const { dialed, alternate } = errorBodyOf(error);
  return {
    ...permissionFailure(error),
    dialed: typeof dialed === 'boolean' ? dialed : null,
    alternate: alternateOf(alternate),
  };
};
