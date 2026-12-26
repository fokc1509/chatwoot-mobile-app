import { getHttpStatus } from './httpUtils';

/**
 * Body text of a role refusal. The server answers it with 401, the same status as an expired
 * session (cw-arqos `app/controllers/concerns/request_exception_handler.rb`, Pundit rescue).
 */
export const PERMISSION_REFUSAL_ERROR = 'You are not authorized to do this action';

export type UnauthorizedKind = 'forbidden' | 'session';

/** Tells what a 401 body means: the role lacks the permission, or the session is gone. */
export const classifyUnauthorized = (responseData: unknown): UnauthorizedKind => {
  const error = (responseData as { error?: unknown } | null | undefined)?.error;
  return error === PERMISSION_REFUSAL_ERROR ? 'forbidden' : 'session';
};

const responseData = (error: unknown): unknown =>
  (error as { response?: { data?: unknown } } | null | undefined)?.response?.data;

/** An HTTP error that means the role may not do this: a 403, or a 401 with the refusal body. */
export const isPermissionDenied = (error: unknown): boolean => {
  const status = getHttpStatus(error);
  return (
    status === 403 || (status === 401 && classifyUnauthorized(responseData(error)) === 'forbidden')
  );
};

/** An HTTP error that means the session is gone; the API interceptor logs the user out. */
export const isExpiredSession = (error: unknown): boolean =>
  getHttpStatus(error) === 401 && classifyUnauthorized(responseData(error)) === 'session';
