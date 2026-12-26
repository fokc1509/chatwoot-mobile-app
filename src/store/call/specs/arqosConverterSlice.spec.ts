import type { RootState } from '@/store';

import reducer, { converterKnown, selectHasConverter } from '../arqosConverterSlice';

const initial = reducer(undefined, { type: 'INIT' });
const stateOf = (arqosConverters?: typeof initial) =>
  ({ auth: { user: { id: 1, account_id: 1 } }, arqosConverters }) as unknown as RootState;

it('keeps, per inbox, whether the server has the converter', () => {
  const on = reducer(initial, converterKnown({ accountId: 1, inboxId: 8, enabled: true }));
  const both = reducer(on, converterKnown({ accountId: 1, inboxId: 9, enabled: false }));
  expect(selectHasConverter(stateOf(both), 8)).toBe(true);
  expect(selectHasConverter(stateOf(both), 9)).toBe(false);
  const off = reducer(both, converterKnown({ accountId: 1, inboxId: 8, enabled: false }));
  expect(selectHasConverter(stateOf(off), 8)).toBe(false);
});

it('tells an unknown inbox from one without the converter', () => {
  expect(selectHasConverter(stateOf(initial), 8)).toBeUndefined();
  expect(selectHasConverter(stateOf(initial))).toBeUndefined();
});

it('keeps the answers of each account apart', () => {
  const on = reducer(initial, converterKnown({ accountId: 1, inboxId: 8, enabled: true }));
  const both = reducer(on, converterKnown({ accountId: 2, inboxId: 8, enabled: false }));
  // The selected account, unless told otherwise.
  expect(selectHasConverter(stateOf(both), 8)).toBe(true);
  expect(selectHasConverter(stateOf(both), 8, 2)).toBe(false);
  expect(selectHasConverter(stateOf(both), 8, 3)).toBeUndefined();
  const signedOut = { auth: { user: null }, arqosConverters: both } as unknown as RootState;
  expect(selectHasConverter(signedOut, 8)).toBeUndefined();
});

it('forgets all of them on logout', () => {
  const known = reducer(initial, converterKnown({ accountId: 1, inboxId: 8, enabled: true }));
  expect(reducer(known, { type: 'auth/logout' })).toEqual({});
});

it('tolerates a state without the slice', () => {
  expect(selectHasConverter(stateOf(undefined), 8)).toBeUndefined();
});
