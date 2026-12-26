import type { UnknownAction } from '@reduxjs/toolkit';

import { hasArqosWzzCalling } from '@/services/voice/arqos/arqosCallMapping';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import { callLogger } from '@/services/voice/callLogger';
import type { RootState } from '@/store';
import { selectCurrentUserAccountId, selectUserId } from '@/store/auth/authSelectors';
import { selectAllInboxes } from '@/store/inbox/inboxSelectors';
import { getHttpStatus } from '@/utils/httpUtils';

import { converterKnown, selectHasConverter } from './arqosConverterSlice';

type Store = { dispatch: (action: UnknownAction) => unknown; getState: () => RootState };

/**
 * Asks whether an inbox has the converter, and records it. Never rejects; a failure other than
 * 404 is false and leaves the inbox as it was known. The service keeps the answer for a while.
 */
export const ensureConverter = async (
  store: Store,
  { inboxId, accountId }: { inboxId: number; accountId?: number },
): Promise<boolean> => {
  const userId = selectUserId(store.getState());
  const account = accountId ?? selectCurrentUserAccountId(store.getState());
  if (!userId || !account) return false;
  let enabled = false;
  try {
    ({ enabled } = await ArqosCallService.rtcConfig(inboxId, account));
  } catch (error) {
    const status = getHttpStatus(error);
    callLogger.debug(`arqos converter: failed (${status})`, '-');
    // 404: a server without the route has no converter.
    if (status !== 404) return false;
  }
  if (selectUserId(store.getState()) !== userId) return false;
  if (selectHasConverter(store.getState(), inboxId, account) !== enabled) {
    store.dispatch(converterKnown({ accountId: account, inboxId, enabled }));
  }
  return enabled;
};

/** Asks for every wzz inbox of the selected account. Never rejects. */
export const probeConverters = async (store: Store): Promise<void> => {
  const inboxes = selectAllInboxes(store.getState()).filter(hasArqosWzzCalling);
  await Promise.all(inboxes.map(({ id }) => ensureConverter(store, { inboxId: id })));
};
