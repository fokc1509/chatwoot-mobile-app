import axios from 'axios';
import { miniSerializeError } from '@reduxjs/toolkit';

import { isCanceledError } from '../httpUtils';

describe('isCanceledError', () => {
  const canceled = new axios.CanceledError('Ignoring response for a previous account');

  it('recognizes the axios error and the form a rejected thunk serializes it to', () => {
    expect(isCanceledError(canceled)).toBe(true);
    expect(isCanceledError(miniSerializeError(canceled))).toBe(true);
  });

  it.each([new Error('x'), { message: 'Sem permissão' }, 'texto', null, undefined])(
    'is false for %p',
    error => expect(isCanceledError(error)).toBe(false),
  );
});
