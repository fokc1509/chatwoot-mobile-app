import type { UnknownAction } from '@reduxjs/toolkit';

import { inboxActions } from '@/store/inbox/inboxActions';

type Reload = ReturnType<typeof inboxActions.fetchInboxes>;
type Dispatch = (action: Reload | UnknownAction) => unknown;

/**
 * Loads the inboxes again during a call action. Never rejects. A logout waits for it, and so may the
 * action, so it has a limit; the action gives the only notice.
 */
export const reloadInboxes = async (dispatch: Dispatch): Promise<void> => {
  await dispatch(inboxActions.fetchInboxes({ timeout: 8_000, skipGlobalErrorHandler: true }));
};
