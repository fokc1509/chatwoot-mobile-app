import { PERMISSION_REFUSAL_ERROR } from '@/utils/unauthorized';

import {
  classifyArqosCallError,
  classifyArqosConnectError,
  classifyArqosRtcError,
  notDialedText,
  serverErrorText,
} from '../arqosCallErrors';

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

describe('classifyArqosRtcError', () => {
  it.each([
    ['404', httpError(404), 'gone'],
    ['409', httpError(409), 'gone'],
    ['422', httpError(422, { error: 'Sem linha' }), 'rejected'],
    ['401 role refusal', httpError(401, { error: PERMISSION_REFUSAL_ERROR }), 'forbidden'],
    ['403', httpError(403), 'forbidden'],
    ['401 lost session', httpError(401, { errors: ['You need to sign in'] }), 'session'],
    ['a timeout', Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }), 'unsettled'],
    ['502', httpError(502), 'unsettled'],
    ['503', httpError(503), 'unsettled'],
    ['504', httpError(504), 'unsettled'],
    ['520 (Cloudflare)', httpError(520), 'unsettled'],
    ['524 (Cloudflare)', httpError(524), 'unsettled'],
    [
      'a request canceled by an account switch',
      Object.assign(new Error('canceled'), { name: 'CanceledError' }),
      'failed',
    ],
    ['500', httpError(500), 'failed'],
    ['501', httpError(501), 'failed'],
    ['519', httpError(519), 'failed'],
    ['525 (Cloudflare, never reached the server)', httpError(525), 'failed'],
    ['400', httpError(400), 'failed'],
  ])('%s', (_name, error, expected) => {
    expect(classifyArqosRtcError(error)).toBe(expected);
  });
});

describe('serverErrorText', () => {
  it.each([
    ['the text of a 422, trimmed', httpError(422, { error: ' Sem linha ' }), 'Sem linha'],
    ['a blank text', httpError(422, { error: '  ' }), undefined],
    ['a value that is not text', httpError(422, { error: { code: 1 } }), undefined],
    ['a 422 without body', httpError(422), undefined],
    ['a 500', httpError(500, { error: 'Internal error' }), undefined],
    ['a network error', new Error('Network Error'), undefined],
  ])('%s', (_name, error, expected) => {
    expect(serverErrorText(error)).toBe(expected);
  });
});

describe('notDialedText', () => {
  it.each([
    ['the text of a 503, trimmed', httpError(503, { error: ' Ocupadas. ' }), 'Ocupadas.'],
    ['the text of a 502', httpError(502, { error: 'Sem áudio.' }), 'Sem áudio.'],
    ['an HTML page', httpError(503, '<html>Service Unavailable</html>'), undefined],
    ['a blank text', httpError(503, { error: '  ' }), undefined],
    ['a value that is not text', httpError(502, { error: { code: 1 } }), undefined],
    ['a text too long for a notice', httpError(502, { error: 'x'.repeat(201) }), undefined],
    ['a 503 without body', httpError(503), undefined],
    ['a 504', httpError(504, { error: 'Timeout' }), undefined],
    ['a 422', httpError(422, { error: 'Sem linha' }), undefined],
    ['a network error', new Error('Network Error'), undefined],
  ])('%s', (_name, error, expected) => {
    expect(notDialedText(error)).toBe(expected);
  });
});
