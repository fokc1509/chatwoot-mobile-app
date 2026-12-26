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
