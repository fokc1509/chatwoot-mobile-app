import type { UnknownAction } from '@reduxjs/toolkit';

import { wzzLines } from '@/services/voice/arqos/arqosCallMapping';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosRtcConfig, CallLine } from '@/services/voice/arqos/arqosCallTypes';
import { callLogger } from '@/services/voice/callLogger';
import type { RootState } from '@/store';
import { selectCurrentUserAccountId, selectUserId } from '@/store/auth/authSelectors';
import { selectAllInboxes } from '@/store/inbox/inboxSelectors';
import { getHttpStatus } from '@/utils/httpUtils';

import { converterKnown, selectHasConverter } from './arqosConverterSlice';

type Store = { dispatch: (action: UnknownAction) => unknown; getState: () => RootState };

type InboxLine = { inboxId: number; accountId: number; line?: CallLine };

/** The converter of a line and its ICE servers. Rejects when the server cannot be asked. */
export const lineRtcConfig = ({ inboxId, accountId, line }: InboxLine): Promise<ArqosRtcConfig> =>
  line === 'secondary'
    ? ArqosCallService.rtcConfig(inboxId, accountId, line)
    : ArqosCallService.rtcConfig(inboxId, accountId);

/**
 * Asks whether an inbox's line has the converter, and records it. Never rejects; a failure is false
 * and leaves the line as it was known. The service keeps the answer for a while.
 */
export const ensureConverter = async (
  store: Store,
  { inboxId, accountId, line }: Omit<InboxLine, 'accountId'> & { accountId?: number },
): Promise<boolean> => {
  const userId = selectUserId(store.getState());
  const account = accountId ?? selectCurrentUserAccountId(store.getState());
  if (!userId || !account) return false;
  let enabled = false;
  try {
    ({ enabled } = await lineRtcConfig({ inboxId, accountId: account, line }));
  } catch (error) {
    callLogger.debug(`arqos converter: failed (${getHttpStatus(error)})`, '-');
    return false;
  }
  if (selectUserId(store.getState()) !== userId) return false;
  if (selectHasConverter(store.getState(), inboxId, account, line) !== enabled) {
    store.dispatch(converterKnown({ accountId: account, inboxId, line, enabled }));
  }
  return enabled;
};

/** Asks for every wzz line of every inbox of the selected account. Never rejects. */
export const probeConverters = async (store: Store): Promise<void> => {
  const lines = selectAllInboxes(store.getState()).flatMap(inbox =>
    wzzLines(inbox).map(line => ({ inboxId: inbox.id, line })),
  );
  await Promise.all(lines.map(line => ensureConverter(store, line)));
};
