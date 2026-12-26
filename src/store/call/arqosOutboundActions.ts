import { createAsyncThunk } from '@reduxjs/toolkit';

import { VOICE_CALL_PROVIDERS } from '@/constants';
import i18n from '@/i18n';
import { classifyArqosConnectError } from '@/services/voice/arqos/arqosCallErrors';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type {
  ArqosAnswerEvent,
  ArqosConnectResult,
  ArqosPermissionUpdateEvent,
} from '@/services/voice/arqos/arqosCallTypes';
import { arqosOutboundCall, fixAnswerSetup } from '@/services/voice/arqos/arqosOutbound';
import { callEngine } from '@/services/voice/callEngine';
import { callLogger } from '@/services/voice/callLogger';
import { isSessionClosing, trackActionDrain } from '@/services/voice/pendingJoins';
import { setWebrtcConnectedHandler } from '@/services/voice/webrtcEngine';
import type { AppDispatch, RootState } from '@/store';
import { selectCurrentUserAccountId, selectUserId } from '@/store/auth/authSelectors';
import { selectConversationById } from '@/store/conversation/conversationSelectors';
import { getHttpStatus } from '@/utils/httpUtils';
import { showToast } from '@/utils/toastUtils';
import { reportOutboundFailure } from '@/utils/voiceCallFeedback';

import {
  arqosCallActions,
  findOutboundCall,
  isOutboundRinging,
  lookUpCallState,
  requestQuietly,
  startConnecting,
  stopConnecting,
} from './arqosCallActions';
import {
  permissionCleared,
  permissionRequested,
  permissionUpdated,
  selectArqosCallPermission,
} from './arqosPermissionSlice';
import { keepAudioChoices } from './callActions';
import {
  selectDismissedCallSids,
  selectHasActiveCall,
  selectHasIncomingCall,
  selectIsJoining,
  selectLocalCallSid,
  selectPlacingCall,
} from './callSelectors';
import { addCall, markLocalCall, setCallActive, setPlacingCall } from './callSlice';
import type { CallerSnapshot } from './callTypes';
import { holdEarlyAnswer, takeEarlyOutboundEvents } from './earlyOutboundEvents';

type Store = { dispatch: AppDispatch; getState: () => RootState };

export type StartArqosCallParams = {
  accountId: number;
  conversationDisplayId: number;
  inboxId?: number;
  // Shown on the call screen; see arqosCallerOf.
  caller?: CallerSnapshot | null;
};

export type StartArqosCallResult =
  | 'ringing'
  | 'permission_required'
  | 'forbidden'
  | 'failed'
  | 'busy'
  | 'cancelled';

// The server has no limit of its own.
const RING_LIMIT_MS = 60_000;

const TEXTS = 'CONVERSATION.CALLS.ARQOS';
const notify = (key: string) => showToast({ message: i18n.t(key) });

// The last call this device placed. Its other devices get the same events.
let placed: { callSid: string; isAnswered: boolean } | null = null;

const isStillPlaced = (state: RootState, callSid: string) =>
  placed?.callSid === callSid && !!findOutboundCall(state, callSid);

const endWithNotice = ({ dispatch }: Pick<Store, 'dispatch'>, callSid: string, key: string) => {
  // Otherwise the end would give a notice of its own.
  stopConnecting(callSid);
  notify(`${TEXTS}.${key}`);
  dispatch(arqosCallActions.end(callSid));
};

/** Meta's answer: the audio may connect. Kept when it overtakes the response of `connect`. */
export const applyOutboundAnswer = (
  store: Store,
  { call_id: callSid, sdp }: Pick<ArqosAnswerEvent, 'call_id' | 'sdp'>,
) => {
  if (!sdp) return;
  const state = store.getState();
  if (!placed || !isStillPlaced(state, callSid)) {
    const isPlacing = selectPlacingCall(state)?.backend === 'arqos';
    callLogger.debug(`arqos answer: ${isPlacing ? 'kept' : 'ignored'}`, callSid);
    if (isPlacing) holdEarlyAnswer(callSid, sdp);
    return;
  }
  if (placed.isAnswered) return;
  placed.isAnswered = true;
  callLogger.debug('arqos answer: applied', callSid);
  const fail = () => {
    if (isStillPlaced(store.getState(), callSid)) endWithNotice(store, callSid, 'CONNECT_FAILED');
  };
  // From here this limit replaces the one on the ringing.
  startConnecting(callSid, fail);
  callEngine.whatsapp.applyAnswer(fixAnswerSetup(sdp)).catch(fail);
};

/** The contact allowed or refused to be called. The user calls again on their own. */
export const applyPermissionUpdate = (store: Store, event: ArqosPermissionUpdateEvent) => {
  const { account_id: accountId, conversation_id: conversationDisplayId } = event;
  const status = ({ APPROVED: 'approved', DENIED: 'denied' } as const)[event.status ?? ''];
  const state = store.getState();
  if (!status || Number(accountId) !== Number(selectCurrentUserAccountId(state))) return;
  const isWaiting =
    selectArqosCallPermission(state, accountId, conversationDisplayId) === 'waiting';
  if (!isWaiting && !selectConversationById(state, conversationDisplayId)) return;
  store.dispatch(permissionUpdated({ accountId, conversationDisplayId, status }));
  notify(`${TEXTS}.${status === 'approved' ? 'PERMISSION_APPROVED' : 'PERMISSION_DENIED'}`);
};

/** A lost connection of a call that was never active; false for any other call. */
export const endLostOutboundCall = (store: Store): boolean => {
  const state = store.getState();
  const callSid = selectLocalCallSid(state);
  const call = callSid ? findOutboundCall(state, callSid) : undefined;
  if (!call || call.isActive) return false;
  endWithNotice(store, call.callSid, 'CONNECT_FAILED');
  return true;
};

/**
 * For a `connect` whose outcome is unknown: the contact's phone may ring for a call whose id never
 * reached the app.
 */
const endIfPlaced = (params: StartArqosCallParams, getState: () => RootState) =>
  lookUpCallState(params, getState, async (state, isThisUsers) => {
    const callSid = state.call_sid;
    const isFound = !!callSid && isThisUsers && isOutboundRinging(state);
    callLogger.debug(`arqos placement lookup: ${isFound ? 'ringing' : 'none'}`, callSid ?? '-');
    if (!isFound) return false;
    const inboxId = params.inboxId ?? state.inbox_id;
    await requestQuietly('terminate', { ...params, callSid, inboxId });
    return true;
  });

// By conversation: what is still open about an earlier attempt. The server only keeps the latest
// call of a conversation, so a new one must not start before the earlier one is over.
const unsettled = new Map<string, Promise<unknown>>();

const keepUntilSettled = (key: string, work: Promise<unknown>) => {
  const settled = work
    .catch(() => {})
    .then(() => {
      if (unsettled.get(key) === settled) unsettled.delete(key);
    });
  unsettled.set(key, settled);
};

const place = async (
  params: StartArqosCallParams,
  { dispatch, getState }: Store,
): Promise<StartArqosCallResult> => {
  const { accountId, conversationDisplayId, inboxId, caller } = params;
  const target = { accountId, conversationDisplayId };
  const key = `${accountId}:${conversationDisplayId}`;
  const userId = selectUserId(getState());
  const isSameUser = () => selectUserId(getState()) === userId;
  const log = (step: string, callSid = '-') => callLogger.debug(`arqos outbound: ${step}`, callSid);

  log('started');
  dispatch(
    setPlacingCall({
      inboxId,
      provider: VOICE_CALL_PROVIDERS.WHATSAPP,
      accountId,
      caller,
      backend: 'arqos',
    }),
  );
  const placing = selectPlacingCall(getState());
  // Ended by the user, by an answered call or by a logout; all of them clear it.
  const isCancelled = () => selectPlacingCall(getState()) !== placing;

  const offering = callEngine.whatsapp.createOffer();
  const media = callEngine.session();
  const releaseMedia = () => callEngine.hangup('whatsapp', media).catch(() => {});

  const ring = async (callSid: string, callInboxId: number): Promise<StartArqosCallResult> => {
    const call = arqosOutboundCall({ ...target, callId: callSid, inboxId: callInboxId, caller });
    if (isCancelled()) {
      log('cancelled', callSid);
      await releaseMedia();
      if (isSameUser()) await requestQuietly('terminate', call);
      return 'cancelled';
    }
    if (selectDismissedCallSids(getState()).includes(callSid)) {
      log('already over', callSid);
      takeEarlyOutboundEvents(callSid);
      await releaseMedia();
      notify(`${TEXTS}.ENDED`);
      return 'cancelled';
    }
    log('ringing', callSid);
    placed = { callSid, isAnswered: false };
    setWebrtcConnectedHandler(() => {
      // The handler outlives this call; a newer session is not its audio.
      if (callEngine.session() !== media || !isStillPlaced(getState(), callSid)) return;
      log('audio connected', callSid);
      stopConnecting(callSid);
      dispatch(setCallActive(callSid));
      keepAudioChoices(getState);
    });
    dispatch(permissionCleared(target));
    dispatch(markLocalCall(callSid));
    // The system call bridge reports it to the phone from the store.
    dispatch(addCall(call));
    startConnecting(
      callSid,
      () => {
        if (isStillPlaced(getState(), callSid)) endWithNotice({ dispatch }, callSid, 'NO_ANSWER');
      },
      RING_LIMIT_MS,
    );
    const { sdpAnswer } = takeEarlyOutboundEvents(callSid);
    if (sdpAnswer)
      applyOutboundAnswer({ dispatch, getState }, { call_id: callSid, sdp: sdpAnswer });
    return 'ringing';
  };

  const connect = async (sdpOffer: string): Promise<StartArqosCallResult> => {
    let result: ArqosConnectResult;
    try {
      result = await ArqosCallService.connect(conversationDisplayId, sdpOffer, accountId);
    } catch (error) {
      const kind = classifyArqosConnectError(error);
      log(`refused: ${kind} (${getHttpStatus(error)})`);
      if (kind === 'unsettled') keepUntilSettled(key, endIfPlaced(params, getState));
      await releaseMedia();
      if (isCancelled()) return 'cancelled';
      if (kind === 'forbidden') {
        notify('ERRORS.NOT_ALLOWED');
        return 'forbidden';
      }
      if (kind !== 'session') notify(`${TEXTS}.OUTBOUND_FAILED`);
      return 'failed';
    }
    if (result.kind === 'ringing') return ring(result.callId, result.inboxId);
    log('permission required');
    await releaseMedia();
    // The contact got the request even if the user gave up.
    if (isSameUser()) dispatch(permissionRequested(target));
    if (isCancelled()) return 'cancelled';
    notify(`${TEXTS}.PERMISSION_REQUESTED`);
    return 'permission_required';
  };

  try {
    let sdpOffer: string;
    try {
      sdpOffer = await offering;
    } catch (error) {
      log(`audio failed: ${(error as Error)?.name}`);
      await releaseMedia();
      if (isCancelled()) return 'cancelled';
      reportOutboundFailure(error, `${TEXTS}.OUTBOUND_FAILED`);
      return 'failed';
    }
    await unsettled.get(key);
    if (isCancelled()) {
      await releaseMedia();
      return 'cancelled';
    }
    const connecting = connect(sdpOffer);
    keepUntilSettled(key, connecting);
    return await connecting;
  } finally {
    if (!isCancelled()) dispatch(setPlacingCall(null));
  }
};

/** Calls that the user makes through the Arqos server. */
export const arqosOutboundActions = {
  /**
   * Calls the contact of a conversation. Shows its own notices, except for `busy`. Ending it before
   * it rings is upstream's `cancelPlacingCall`; from then on, any end of the call itself.
   */
  start: createAsyncThunk<StartArqosCallResult, StartArqosCallParams, { state: RootState }>(
    'calls/arqosStart',
    async (params, { dispatch, getState }) => {
      const state = getState();
      if (
        selectHasActiveCall(state) ||
        selectHasIncomingCall(state) ||
        selectPlacingCall(state) ||
        selectIsJoining(state) ||
        isSessionClosing()
      ) {
        return 'busy';
      }
      const placement = place(params, { dispatch: dispatch as AppDispatch, getState });
      // A logout waits for it, so that a call placed meanwhile can still be ended.
      trackActionDrain(placement);
      return placement;
    },
  ),
};
