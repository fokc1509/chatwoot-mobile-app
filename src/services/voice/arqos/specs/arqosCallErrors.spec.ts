import { PERMISSION_REFUSAL_ERROR } from '@/utils/unauthorized';

import { classifyArqosCallError, classifyArqosConnectError } from '../arqosCallErrors';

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

describe('classifyArqosConnectError', () => {
  it.each([
    ['401 role refusal', httpError(401, { error: PERMISSION_REFUSAL_ERROR }), 'forbidden'],
    ['401 lost session', httpError(401, { errors: ['You need to sign in'] }), 'session'],
    ['a network error', new Error('Network Error'), 'unsettled'],
    ['a timeout', Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }), 'unsettled'],
    ['502', httpError(502), 'unsettled'],
    ['504', httpError(504), 'unsettled'],
    ['524 (Cloudflare)', httpError(524), 'unsettled'],
    ['500 without body', httpError(500), 'failed'],
    ['404 (no such conversation)', httpError(404), 'failed'],
    ['422', httpError(422), 'failed'],
  ])('%s', (_name, error, expected) => {
    expect(classifyArqosConnectError(error)).toBe(expected);
  });
});
