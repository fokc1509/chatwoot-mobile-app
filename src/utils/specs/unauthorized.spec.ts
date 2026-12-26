import { PERMISSION_REFUSAL_ERROR, classifyUnauthorized } from '../unauthorized';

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
