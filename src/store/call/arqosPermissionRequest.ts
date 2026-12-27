import { createAsyncThunk } from '@reduxjs/toolkit';

import i18n from '@/i18n';
import { classifyArqosCallError, permissionFailure } from '@/services/voice/arqos/arqosCallErrors';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { CallLine } from '@/services/voice/arqos/arqosCallTypes';
import { callLogger } from '@/services/voice/callLogger';
import { isSessionClosing } from '@/services/voice/pendingJoins';
import type { RootState } from '@/store';
import { selectUserId } from '@/store/auth/authSelectors';
import { inboxActions } from '@/store/inbox/inboxActions';
import { getHttpStatus, isCanceledError } from '@/utils/httpUtils';
import { showToast } from '@/utils/toastUtils';

import { toastArqosFailure } from './arqosCallNotices';
import { permissionRequested } from './arqosPermissionSlice';

export type RequestArqosPermissionParams = {
  accountId: number;
  conversationDisplayId: number;
  line: CallLine;
};

/**
 * `approved`: the contact had already allowed it, nothing was sent, and the caller may dial.
 * `busy`: the same request is still open. `cancelled`: the user logged out meanwhile.
 */
export type RequestArqosPermissionResult =
  | 'requested'
  | 'approved'
  | 'forbidden'
  | 'failed'
  | 'busy'
  | 'cancelled';

// Each request is a message to the contact.
const openRequests = new Set<string>();

/** Asks the contact to allow calls by a line. Shows its own notices; never dials. */
export const requestPermission = createAsyncThunk<
  RequestArqosPermissionResult,
  RequestArqosPermissionParams,
  { state: RootState }
>('calls/arqosRequestPermission', async (target, { dispatch, getState }) => {
  const { accountId, conversationDisplayId, line } = target;
  const key = `${accountId}:${conversationDisplayId}:${line}`;
  if (openRequests.has(key) || isSessionClosing()) return 'busy';
  const userId = selectUserId(getState());
  const isSameUser = () => selectUserId(getState()) === userId;
  openRequests.add(key);
  try {
    const status = await ArqosCallService.requestPermission(conversationDisplayId, line, accountId);
    if (!isSameUser()) return 'cancelled';
    if (status === 'approved') return 'approved';
    dispatch(permissionRequested(target));
    showToast({ message: i18n.t('CONVERSATION.CALLS.ARQOS.PERMISSION_REQUESTED') });
    return 'requested';
  } catch (error) {
    callLogger.debug(`arqos permission request: failed (${getHttpStatus(error)})`, '-');
    if (!isSameUser()) return 'cancelled';
    const kind = classifyArqosCallError(error);
    if (kind === 'forbidden') {
      showToast({ message: i18n.t('ERRORS.NOT_ALLOWED') });
      return 'forbidden';
    }
    if (kind === 'session' || isCanceledError(error)) return 'failed';
    const failure = permissionFailure(error);
    // An earlier request still waits for its answer.
    if (failure.code === 'permission_rate_limited') dispatch(permissionRequested(target));
    if (failure.code === 'line_changed') {
      await dispatch(inboxActions.fetchInboxes());
      if (!isSameUser()) return 'cancelled';
    }
    // Without a response the contact may have got it: the general notice does not deny it.
    toastArqosFailure(failure);
    return 'failed';
  } finally {
    openRequests.delete(key);
  }
});
