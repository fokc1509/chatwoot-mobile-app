type ErrorWithStatus = { response?: { status?: unknown } };

/** HTTP status of an axios-like error; undefined for network errors/timeouts. */
export const getHttpStatus = (error: unknown): number | undefined => {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const status = (error as ErrorWithStatus).response?.status;
  return typeof status === 'number' ? status : undefined;
};

/**
 * True for a request APIService canceled because the user switched accounts while it was in
 * flight. Matches by name, as the upstream slices do, so it also recognizes the serialized
 * `action.error` of a thunk that rethrew it. Its outcome belongs to the previous account:
 * nothing should be shown or stored for it.
 */
export const isCanceledError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { name?: unknown }).name === 'CanceledError';
