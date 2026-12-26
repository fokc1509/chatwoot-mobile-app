import {
  PERMISSION_REFUSAL_ERROR,
  classifyUnauthorized,
  isExpiredSession,
  isPermissionDenied,
} from '../unauthorized';

describe('classifyUnauthorized', () => {
  it('reads the server authorization refusal as forbidden', () => {
    expect(classifyUnauthorized({ error: 'You are not authorized to do this action' })).toBe(
      'forbidden',
    );
    expect(classifyUnauthorized({ error: PERMISSION_REFUSAL_ERROR })).toBe('forbidden');
  });

  it.each([
    ['devise errors', { errors: ['You need to sign in or sign up before continuing.'] }],
    ['an empty body', {}],
    ['no body', undefined],
    ['a null body', null],
    ['a string body', PERMISSION_REFUSAL_ERROR],
    ['another error text', { error: 'Account is suspended' }],
    ['a non-string error', { error: [PERMISSION_REFUSAL_ERROR] }],
  ])('reads %s as a lost session', (_name, body) => {
    expect(classifyUnauthorized(body)).toBe('session');
  });
});

describe('isPermissionDenied and isExpiredSession', () => {
  const httpError = (status: number, data: unknown = {}) => ({ response: { status, data } });
  const refusal = { error: PERMISSION_REFUSAL_ERROR };

  it.each([
    ['a refusal 401', httpError(401, refusal), true, false],
    ['a session 401', httpError(401, { errors: ['Sign in'] }), false, true],
    ['a 403', httpError(403), true, false],
    ['a 500 with the refusal text', httpError(500, refusal), false, false],
    ['a network error', new Error('Network Error'), false, false],
    ['nothing', undefined, false, false],
  ])('%s', (_name, error, denied, expired) => {
    expect(isPermissionDenied(error)).toBe(denied);
    expect(isExpiredSession(error)).toBe(expired);
  });
});
