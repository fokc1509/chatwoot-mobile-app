import { PERMISSION_REFUSAL_ERROR } from '@/utils/unauthorized';

import { classifyArqosCallError } from '../arqosCallErrors';

const httpError = (status: number, data?: unknown) => ({ response: { status, data } });

describe('classifyArqosCallError', () => {
  it.each([
    ['409 (answered or ended)', httpError(409, { error: 'not ringing' }), 'gone'],
    ['404 (no longer this user turn)', httpError(404), 'gone'],
    ['401 role refusal', httpError(401, { error: PERMISSION_REFUSAL_ERROR }), 'forbidden'],
    ['401 lost session', httpError(401, { errors: ['You need to sign in'] }), 'session'],
    ['403', httpError(403), 'forbidden'],
    ['422', httpError(422), 'failed'],
    ['500 without body', httpError(500), 'failed'],
    ['a network error', new Error('Network Error'), 'failed'],
    ['no error value', undefined, 'failed'],
  ])('%s', (_name, error, expected) => {
    expect(classifyArqosCallError(error)).toBe(expected);
  });
});
