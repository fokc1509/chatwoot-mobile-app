import type { RootState } from '@/store';

import reducer, { converterKnown, selectHasConverter } from '../arqosConverterSlice';

const initial = reducer(undefined, { type: 'INIT' });
const stateOf = (arqosConverters?: typeof initial) => ({ arqosConverters }) as RootState;

it('keeps, per inbox, whether the server has the converter', () => {
  const on = reducer(initial, converterKnown({ inboxId: 8, enabled: true }));
  const both = reducer(on, converterKnown({ inboxId: 9, enabled: false }));
  expect(selectHasConverter(stateOf(both), 8)).toBe(true);
  expect(selectHasConverter(stateOf(both), 9)).toBe(false);
  const off = reducer(both, converterKnown({ inboxId: 8, enabled: false }));
  expect(selectHasConverter(stateOf(off), 8)).toBe(false);
});

it('tells an unknown inbox from one without the converter', () => {
  expect(selectHasConverter(stateOf(initial), 8)).toBeUndefined();
  expect(selectHasConverter(stateOf(initial))).toBeUndefined();
});

it('forgets all of them on logout', () => {
  const known = reducer(initial, converterKnown({ inboxId: 8, enabled: true }));
  expect(reducer(known, { type: 'auth/logout' })).toEqual({});
});

it('tolerates a state without the slice', () => {
  expect(selectHasConverter(stateOf(undefined), 8)).toBeUndefined();
});
