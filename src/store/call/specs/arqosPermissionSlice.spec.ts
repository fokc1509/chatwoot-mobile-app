import type { RootState } from '@/store';

import reducer, {
  permissionCleared,
  permissionRequested,
  permissionUpdated,
  selectArqosCallPermission,
} from '../arqosPermissionSlice';

const HERE = { accountId: 1, conversationDisplayId: 42 };
const after = (...actions: Parameters<typeof reducer>[1][]) =>
  actions.reduce(reducer, reducer(undefined, { type: 'INIT' }));
const permission = (state: ReturnType<typeof reducer>, accountId = 1, displayId = 42) =>
  selectArqosCallPermission({ arqosPermissions: state } as RootState, accountId, displayId);

it('knows nothing at first', () => {
  expect(permission(after())).toBeUndefined();
});

it.each(['approved', 'denied'] as const)('goes from waiting to %s', status => {
  const waiting = after(permissionRequested(HERE));
  expect(permission(waiting)).toBe('waiting');
  expect(permission(reducer(waiting, permissionUpdated({ ...HERE, status })))).toBe(status);
});

it('waits again after a new request', () => {
  const state = after(permissionUpdated({ ...HERE, status: 'denied' }), permissionRequested(HERE));
  expect(permission(state)).toBe('waiting');
});

it('keeps equal conversation numbers of two accounts apart', () => {
  const state = after(
    permissionRequested(HERE),
    permissionUpdated({ accountId: 2, conversationDisplayId: 42, status: 'approved' }),
  );
  expect(permission(state)).toBe('waiting');
  expect(permission(state, 2)).toBe('approved');
  expect(permission(state, 1, 43)).toBeUndefined();
});

it('forgets one conversation when cleared, and all of them on logout', () => {
  const other = { accountId: 1, conversationDisplayId: 43 };
  const cleared = after(
    permissionRequested(HERE),
    permissionRequested(other),
    permissionCleared(HERE),
  );
  expect(permission(cleared)).toBeUndefined();
  expect(permission(cleared, 1, 43)).toBe('waiting');
  expect(reducer(cleared, { type: 'auth/logout' })).toEqual({});
});
