import { createAsyncThunk } from '@reduxjs/toolkit';

import { VOICE_CALL_PROVIDERS } from '@/constants';
import i18n from '@/i18n';
import {
  classifyArqosConnectError,
  classifyArqosRtcError,
  connectFailure,
  isUnsettledRequest,
  notDialedText,
  serverErrorText,
} from '@/services/voice/arqos/arqosCallErrors';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type {
  AlternateOffer,
  ArqosAnswerEvent,
  ArqosConnectResult,
  ArqosPermissionUpdateEvent,
  ArqosPickupEvent,
  CallLine,
  LineProvider,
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
  isConnecting,
  startConnecting,
  stopConnecting,
} from './arqosCallActions';
import { toastArqosFailure } from './arqosCallNotices';
import { reloadInboxes } from './arqosInboxReload';
import { outboundEnd } from './arqosOutboundEnd';
import { requestPermission } from './arqosPermissionRequest';
import {
  permissionCleared,
  permissionRequested,
  permissionUpdated,
  selectArqosCallPermission,
} from './arqosPermissionSlice';
import { selectIsReconnecting } from './arqosReconnectSlice';
import { createWzzOffer, outboundMedia } from './arqosWzzOutbound';
import { watchWzzCall } from './arqosWzzReconnect';
import { keepAudioChoices } from './callActions';
import {
  selectDismissedCallSids,
  selectHasActiveCall,
  selectHasIncomingCall,
  selectIsJoining,
  selectIsMuted,
  selectLocalCallSid,
  selectPlacingCall,
} from './callSelectors';
import {
  addCall,
  clearActiveCall,
  clearLocalCall,
  dismissCall,
  markLocalCall,
  setCallActive,
  setPlacingCall,
} from './callSlice';
import type { CallerSnapshot, LiveCall } from './callTypes';
import { holdEarlyAccept, holdEarlyAnswer, takeEarlyOutboundEvents } from './earlyOutboundEvents';

type Store = { dispatch: AppDispatch; getState: () => RootState };

export type StartArqosCallParams = {
  accountId: number;
  conversationDisplayId: number;
  inboxId?: number;
  // Absent: the primary.
  line?: CallLine;
  // That of a line the server offered. The call is only placed if the inbox has that line by it.
  expectedProvider?: LineProvider;
  // Shown on the call screen; see arqosCallerOf.
  caller?: CallerSnapshot | null;
};

// The `code` of a refusal that may come with an alternate.
const ALTERNATE_REASONS = [
  'line_token_invalid',
  'line_disconnected',
  'provider_unreachable',
  'provider_error',
] as const;

type UsableOffer = AlternateOffer & { line: 'secondary' };

/** The only offer there may be: of the secondary, for a call by the primary. */
const usableOffer = (asked: CallLine, offer: AlternateOffer | null): UsableOffer | null =>
  asked === 'primary' && offer?.line === 'secondary'
    ? { line: offer.line, provider: offer.provider }
    : null;

/** The line cannot call and the server offers another. Nothing was shown or sent to the contact. */
export type ArqosAlternateOffered = {
  status: 'alternate_offered';
  reason: 'permission_required' | (typeof ALTERNATE_REASONS)[number];
  alternate: UsableOffer;
};

export type StartArqosCallResult =
  | ArqosAlternateOffered
  | 'ringing'
  | 'permission_required'
  | 'forbidden'
  | 'failed'
  | 'busy'
  | 'cancelled';

// The server has no limit of its own.
const RING_LIMIT_MS = 60_000;
// The server sends the pickup event once: with the socket down at that moment, it is lost.
const PICKUP_CHECK_INTERVAL_MS = 4_000;
// How often to look whether the reconnect ended that an unanswered call waits for.
const RECONNECT_POLL_MS = 500;
// From the offer to the converter until its audio connects.
const WZZ_AUDIO_LIMIT_MS = 20_000;

const TEXTS = 'CONVERSATION.CALLS.ARQOS';
const notify = (key: string) => showToast({ message: i18n.t(key) });

// The last call this device placed. Its other devices get the same events.
let placed: {
  callSid: string;
  isAnswered: boolean;
  isAudioConnected: boolean;
  isPickedUp: boolean;
  // Otherwise the server never tells, and the connected audio counts as the pickup.
  hasPickupEvent: boolean;
  // From the start of a reconnect, the first offer and its outcome no longer count.
  isTakenOver: boolean;
  // The open request that asks the server for the pickup.
  checking?: Promise<void>;
  // The last of them got no state.
  hasCheckFailed?: boolean;
  // The ringing is over, and the end waits for the reconnect and one more such request.
  isEndWaiting?: boolean;
} | null = null;

const isStillPlaced = (state: RootState, callSid: string) =>
  placed?.callSid === callSid && !!findOutboundCall(state, callSid);

const endWithNotice = ({ dispatch }: Pick<Store, 'dispatch'>, callSid: string, key: string) => {
  // Otherwise the end would give a notice of its own.
  stopConnecting(callSid);
  notify(`${TEXTS}.${key}`);
  dispatch(arqosCallActions.end(callSid));
};

const failToConnect = (store: Store, callSid: string) => {
  if (isStillPlaced(store.getState(), callSid)) endWithNotice(store, callSid, 'CONNECT_FAILED');
};

/** The server says that the call is over. */
const closeEnded = ({ dispatch, getState }: Store, callSid: string) => {
  stopConnecting(callSid);
  notify(`${TEXTS}.ENDED`);
  dispatch(dismissCall(callSid));
  dispatch(clearActiveCall());
  dispatch(clearLocalCall(callSid));
  callEngine.hangup('whatsapp').catch(() => {});
};

/** Once the contact picked up and the audio is connected, in either order. */
const activateWhenReady = ({ dispatch, getState }: Store, callSid: string) => {
  if (!placed?.isAudioConnected || (placed.hasPickupEvent && !placed.isPickedUp)) return;
  stopConnecting(callSid);
  dispatch(setCallActive(callSid));
  // A reconnect restores them at its end, and would take the speaker for a new choice of the user.
  if (placed.isTakenOver && selectIsReconnecting(getState(), callSid)) return;
  keepAudioChoices(getState);
};

/** The contact picked up. Kept when it overtakes the response of `connect`. */
export const applyOutboundPickup = (
  store: Store,
  { call_id: callSid }: Pick<ArqosPickupEvent, 'call_id'>,
) => {
  const state = store.getState();
  if (!placed || !isStillPlaced(state, callSid)) {
    const isPlacing = selectPlacingCall(state)?.backend === 'arqos';
    callLogger.debug(`arqos pickup: ${isPlacing ? 'kept' : 'ignored'}`, callSid);
    if (isPlacing) holdEarlyAccept(callSid);
    return;
  }
  if (!placed.hasPickupEvent || placed.isPickedUp) return;
  placed.isPickedUp = true;
  callLogger.debug('arqos pickup: applied', callSid);
  // The audio may already have a limit, from the answer. Set before the other one is dropped.
  if (!placed.isAudioConnected && !isConnecting(callSid, 'audio')) {
    startConnecting(callSid, () => failToConnect(store, callSid));
  }
  stopConnecting(callSid, 'ring');
  activateWhenReady(store, callSid);
};

type PickupState = 'picked up' | 'not yet' | 'ended';

const requestPickupState = async (call: LiveCall): Promise<PickupState> => {
  const { callSid, conversationDisplayId, inboxId, accountId } = call;
  if (call.media === 'wzz') {
    if (!inboxId) return 'not yet';
    const state = await ArqosCallService.rtcStatus(inboxId, callSid, accountId);
    if (state === 'ended') return 'ended';
    return state === 'active' ? 'picked up' : 'not yet';
  }
  if (!conversationDisplayId) return 'not yet';
  const state = await ArqosCallService.callState(conversationDisplayId, accountId);
  const isInProgress = state.call_sid === callSid && state.call_status === 'in-progress';
  return isInProgress ? 'picked up' : 'not yet';
};

/** Asks the server whether the contact of the call that rings here picked up. Never rejects. */
export const checkOutboundPickup = async (store: Store): Promise<void> => {
  const current = placed;
  const call = current && findOutboundCall(store.getState(), current.callSid);
  if (!current?.hasPickupEvent || current.isPickedUp || !call?.conversationDisplayId) return;
  // Until the converter has the offer, a call that was just placed may seem over.
  if (call.media === 'wzz' && !current.isAnswered) return;
  const { callSid } = call;
  const ask = async () => {
    current.hasCheckFailed = false;
    try {
      const state = await requestPickupState(call);
      callLogger.debug(`arqos pickup check: ${state}`, callSid);
      if (!isStillPlaced(store.getState(), callSid)) return;
      if (state === 'picked up') applyOutboundPickup(store, { call_id: callSid });
      if (state === 'ended') {
        closeEnded(store, callSid);
        // Harmless if it is over; otherwise nobody else would stop the contact's phone.
        trackActionDrain(outboundEnd.terminate(call, store.getState));
      }
    } catch (error) {
      current.hasCheckFailed = true;
      callLogger.debug(`arqos pickup check: failed (${getHttpStatus(error)})`, callSid);
    }
  };
  current.checking ??= ask().finally(() => {
    current.checking = undefined;
  });
  await current.checking;
};

const keepCheckingPickup = (store: Store, callSid: string) => {
  checkOutboundPickup(store);
  startConnecting(
    callSid,
    () => {
      if (isStillPlaced(store.getState(), callSid)) keepCheckingPickup(store, callSid);
    },
    PICKUP_CHECK_INTERVAL_MS,
    'check',
  );
};

const endUnanswered = async (store: Store, callSid: string) => {
  const current = placed;
  if (!current || !isStillPlaced(store.getState(), callSid)) return;
  if (current.hasPickupEvent) {
    const isReconnecting = () => selectIsReconnecting(store.getState(), callSid);
    const wasReconnecting = isReconnecting();
    stopConnecting(callSid, 'check');
    // An open request may have read the state before the pickup.
    await current.checking;
    if (isStillPlaced(store.getState(), callSid)) await checkOutboundPickup(store);
    if (!isStillPlaced(store.getState(), callSid) || current.isPickedUp) return;
    // Without a network, a pickup could not be known. The reconnect has a limit of its own.
    if (current.hasCheckFailed && (wasReconnecting || isReconnecting())) {
      current.isEndWaiting = true;
      const endAfterReconnect = () => {
        if (isReconnecting()) waitForReconnect();
        else endUnanswered(store, callSid);
      };
      const waitForReconnect = () =>
        startConnecting(callSid, endAfterReconnect, RECONNECT_POLL_MS, 'check');
      waitForReconnect();
      return;
    }
  }
  endWithNotice(store, callSid, 'NO_ANSWER');
};

/**
 * The SDP answer, from Meta or the converter: the audio may connect. Kept when it overtakes the
 * response of `connect`.
 */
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
  if (placed.isAnswered || placed.isTakenOver) return;
  placed.isAnswered = true;
  callLogger.debug('arqos answer: applied', callSid);
  const current = placed;
  const fail = () => {
    if (!current.isTakenOver) failToConnect(store, callSid);
  };
  if (!isConnecting(callSid, 'audio')) startConnecting(callSid, fail);
  // Without the pickup event, the limit on the audio replaces the one on the ringing.
  if (!placed.hasPickupEvent) stopConnecting(callSid, 'ring');
  callEngine.whatsapp.applyAnswer(fixAnswerSetup(sdp)).catch(fail);
};

/**
 * Connects this device to the converter. The contact's phone already rings, so a failure ends the
 * call. Never rejects.
 */
const sendWzzOffer = async (
  store: Store,
  { callSid, inboxId, accountId }: { callSid: string; inboxId: number; accountId: number },
  sdpOffer: string,
) => {
  const connection = callEngine.connection();
  const isWanted = () =>
    isStillPlaced(store.getState(), callSid) &&
    !placed?.isTakenOver &&
    callEngine.connection() === connection;
  // The watch may have found the connection lost.
  if (!isWanted()) return;
  const deadline = Date.now() + WZZ_AUDIO_LIMIT_MS;
  startConnecting(callSid, () => failToConnect(store, callSid), WZZ_AUDIO_LIMIT_MS);
  try {
    const sdp = await ArqosCallService.rtcOffer(
      inboxId,
      callSid,
      sdpOffer,
      accountId,
      deadline,
      isWanted,
    );
    if (isWanted()) applyOutboundAnswer(store, { call_id: callSid, sdp });
  } catch (error) {
    const status = getHttpStatus(error);
    // Never the error itself, which carries the SDP.
    callLogger.debug(`arqos rtc_offer: failed (${status})`, callSid);
    if (!isWanted()) return;
    // Over, or answered elsewhere: a `terminate` could end someone else's call.
    if (status === 409) closeEnded(store, callSid);
    else failToConnect(store, callSid);
  }
};

/** Keeps the connection of the call that rings here, from now to its end. */
const watchPlaced = (
  store: Store,
  call: { callSid: string; inboxId: number; accountId: number; line: CallLine },
) => {
  const { callSid } = call;
  const current = placed;
  if (!current) return;
  watchWzzCall({
    ...store,
    call,
    stopAudioLimit: () => {
      current.isTakenOver = true;
      // The limit on the ringing and the questions about the pickup go on.
      stopConnecting(callSid, 'audio');
    },
    onAnswered: () => {
      current.isAnswered = true;
    },
    closeEnded: () => closeEnded(store, callSid),
    endCall: () => {
      // Otherwise the end could give a notice of its own.
      stopConnecting(callSid);
      store.dispatch(arqosCallActions.end(callSid));
    },
  });
};

/** The contact allowed or refused to be called. The user calls again on their own. */
export const applyPermissionUpdate = (store: Store, event: ArqosPermissionUpdateEvent) => {
  const { account_id: accountId, conversation_id: conversationDisplayId, line } = event;
  const status = ({ APPROVED: 'approved', DENIED: 'denied' } as const)[event.status ?? ''];
  const state = store.getState();
  if (!status || Number(accountId) !== Number(selectCurrentUserAccountId(state))) return;
  const isWaiting =
    selectArqosCallPermission(state, accountId, conversationDisplayId, line) === 'waiting';
  if (!isWaiting && !selectConversationById(state, conversationDisplayId)) return;
  store.dispatch(permissionUpdated({ accountId, conversationDisplayId, line, status }));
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

const place = async (
  params: StartArqosCallParams,
  { dispatch, getState }: Store,
): Promise<StartArqosCallResult> => {
  const { accountId, conversationDisplayId, inboxId, line = 'primary', caller } = params;
  const target = { accountId, conversationDisplayId };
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

  // The engine session with the audio, once there is one.
  let media: number | undefined;
  const releaseMedia = async () => {
    if (media !== undefined) await callEngine.hangup('whatsapp', media).catch(() => {});
  };
  // Set when the audio goes through the converter.
  let wzzInboxId: number | undefined;
  const isWzz = () => wzzInboxId !== undefined;

  const ring = async ({
    callId: callSid,
    inboxId: callInboxId,
    line,
    hasPickupEvent: tellsPickup = false,
  }: Extract<ArqosConnectResult, { kind: 'ringing' }>): Promise<StartArqosCallResult> => {
    // The converter connects before the contact picks up, so its audio never counts as the pickup.
    const hasPickupEvent = isWzz() || tellsPickup;
    outboundEnd.remember(callSid, { ...target, inboxId: callInboxId });
    const call = arqosOutboundCall({
      ...target,
      callId: callSid,
      inboxId: callInboxId,
      caller,
      ...(isWzz() ? { media: 'wzz' as const } : {}),
      ...(line === 'secondary' ? { line } : {}),
    });
    if (isCancelled()) {
      log('cancelled', callSid);
      await releaseMedia();
      if (isSameUser()) await outboundEnd.terminate(call, getState);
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
    placed = {
      callSid,
      isAnswered: false,
      isAudioConnected: false,
      isPickedUp: false,
      hasPickupEvent,
      isTakenOver: false,
    };
    // Runs again for each connection that a reconnect makes.
    setWebrtcConnectedHandler(() => {
      // The handler outlives this call; a newer session is not its audio.
      if (callEngine.session() !== media || !placed || !isStillPlaced(getState(), callSid)) return;
      log('audio connected', callSid);
      placed.isAudioConnected = true;
      stopConnecting(callSid, 'audio');
      activateWhenReady({ dispatch, getState }, callSid);
      if (hasPickupEvent && !placed.isPickedUp && !placed.isEndWaiting) {
        keepCheckingPickup({ dispatch, getState }, callSid);
      }
    });
    dispatch(permissionCleared({ ...target, line }));
    dispatch(markLocalCall(callSid));
    // The system call bridge reports it to the phone from the store.
    dispatch(addCall(call));
    startConnecting(
      callSid,
      () => endUnanswered({ dispatch, getState }, callSid),
      RING_LIMIT_MS,
      'ring',
    );
    const { sdpAnswer, accepted } = takeEarlyOutboundEvents(callSid);
    if (sdpAnswer)
      applyOutboundAnswer({ dispatch, getState }, { call_id: callSid, sdp: sdpAnswer });
    if (accepted) applyOutboundPickup({ dispatch, getState }, { call_id: callSid });
    if (isWzz()) {
      watchPlaced({ dispatch, getState }, { callSid, inboxId: callInboxId, accountId, line });
    }
    return 'ringing';
  };

  const connect = async (sdpOffer: string): Promise<StartArqosCallResult> => {
    let result: ArqosConnectResult;
    try {
      result = await ArqosCallService.connect(conversationDisplayId, {
        ...(isWzz() ? { provider: 'wzz' } : { provider: 'meta', sdp: sdpOffer }),
        line,
        accountId,
      });
    } catch (error) {
      const kind = isWzz() ? classifyArqosRtcError(error) : classifyArqosConnectError(error);
      log(`refused: ${kind} (${getHttpStatus(error)})`);
      const failure = connectFailure(error);
      const { code } = failure;
      const alternate = usableOffer(line, failure.alternate);
      // How an older server, which sends neither `code` nor `dialed`, tells that it did not dial.
      const notDialed = isWzz() && !code ? notDialedText(error) : undefined;
      const isRefused = failure.dialed === false || code === 'lines_busy' || !!notDialed;
      // Also for what `classifyArqosRtcError` does not count, such as a canceled request: the
      // contact's phone may ring all the same.
      const mayRing =
        failure.dialed === true ||
        code === 'dial_unconfirmed' ||
        (!isRefused && isUnsettledRequest(error));
      if (mayRing && isSameUser()) {
        outboundEnd.lookUp({ ...target, inboxId: wzzInboxId ?? inboxId }, getState);
      }
      await releaseMedia();
      // For the next call to know the new lines. Not awaited: one placed before that is only refused
      // again. A logout waits for it.
      if (code === 'line_changed' && isSameUser()) trackActionDrain(reloadInboxes(dispatch));
      if (isCancelled()) return 'cancelled';
      if (kind === 'forbidden') {
        notify('ERRORS.NOT_ALLOWED');
        return 'forbidden';
      }
      if (kind === 'session') return 'failed';
      const reason = ALTERNATE_REASONS.find(known => known === code);
      if (alternate && reason && !mayRing) {
        return { status: 'alternate_offered', reason, alternate };
      }
      // Without a code, from an older server, only what it wrote about a ZuckZap call is for users.
      const olderText = isWzz() ? (notDialed ?? serverErrorText(error)) : undefined;
      toastArqosFailure(code ? failure : { text: olderText });
      return 'failed';
    }
    if (result.kind === 'ringing') {
      const outcome = await ring(result);
      if (isWzz() && outcome === 'ringing') {
        const { callId: callSid, inboxId: callInboxId } = result;
        // Not awaited: the call is in the store, where it can end on its own.
        sendWzzOffer(
          { dispatch, getState },
          { callSid, inboxId: callInboxId, accountId },
          sdpOffer,
        );
      }
      return outcome;
    }
    if (result.kind === 'other_provider') {
      const { callId: callSid, inboxId: callInboxId } = result;
      log('placed through another provider', callSid);
      await releaseMedia();
      if (isSameUser()) {
        await outboundEnd.terminate({ ...target, callSid, inboxId: callInboxId }, getState);
      }
      if (isCancelled()) return 'cancelled';
      notify(`${TEXTS}.OUTBOUND_FAILED`);
      return 'failed';
    }
    log('permission required');
    await releaseMedia();
    // Only Meta has such a permission.
    if (isWzz()) {
      if (isCancelled()) return 'cancelled';
      notify(`${TEXTS}.OUTBOUND_FAILED`);
      return 'failed';
    }
    const { requested, line: requestedLine } = result;
    const alternate = usableOffer(line, result.alternate);
    // An earlier request still waits for its answer.
    const isRateLimited =
      !requested && !result.alternate && result.permissionError === 'permission_rate_limited';
    // The contact got the request even if the user gave up.
    if (((requested && !alternate) || isRateLimited) && isSameUser()) {
      dispatch(permissionRequested({ ...target, line: requestedLine }));
    }
    if (isCancelled()) return 'cancelled';
    if (alternate) return { status: 'alternate_offered', reason: 'permission_required', alternate };
    if (isRateLimited) {
      toastArqosFailure({ code: result.permissionError });
      return 'failed';
    }
    if (!requested) {
      // With an offer, even one that is of no use, the server did not try to send the request.
      notify(`${TEXTS}.${result.alternate ? 'OUTBOUND_FAILED' : 'PERMISSION_REQUEST_FAILED'}`);
      return 'failed';
    }
    notify(`${TEXTS}.PERMISSION_REQUESTED`);
    return 'permission_required';
  };

  try {
    // Not awaited for Meta, whose offer is created at once.
    const finding = outboundMedia(params, { dispatch, getState });
    const found = finding instanceof Promise ? await finding : finding;
    if (isCancelled()) return 'cancelled';
    if (found.kind === 'unavailable') {
      log('the app cannot call through this inbox');
      notify(`${TEXTS}.OUTBOUND_FAILED`);
      return 'failed';
    }
    if (found.kind === 'wzz') wzzInboxId = found.inboxId;
    let sdpOffer: string;
    try {
      const ownMedia = (session: number) => {
        media = session;
      };
      if (found.kind === 'wzz') {
        sdpOffer = await createWzzOffer(found.inboxId, accountId, { line, isCancelled, ownMedia });
        // The session forgets a mute tapped before it opened, and the contact may hear it before
        // the pickup is known here.
        if (!isCancelled()) await callEngine.setMuted(selectIsMuted(getState()));
      } else {
        const offering = callEngine.whatsapp.createOffer();
        ownMedia(callEngine.session());
        sdpOffer = await offering;
      }
    } catch (error) {
      log(`audio failed: ${(error as Error)?.name}`);
      await releaseMedia();
      if (isCancelled()) return 'cancelled';
      reportOutboundFailure(error, `${TEXTS}.OUTBOUND_FAILED`);
      return 'failed';
    }
    await outboundEnd.requestsSettled(target);
    if (isCancelled()) {
      await releaseMedia();
      return 'cancelled';
    }
    if (outboundEnd.isLookingUp(target)) {
      await releaseMedia();
      notify(`${TEXTS}.PREVIOUS_ENDING`);
      return 'busy';
    }
    const connecting = connect(sdpOffer);
    outboundEnd.trackRequest(target, connecting);
    return await connecting;
  } finally {
    if (!isCancelled()) dispatch(setPlacingCall(null));
  }
};

/** On logout: nothing of this session's calls may reach the next one. */
export const resetOutboundCalls = () => {
  outboundEnd.reset();
  if (!placed) return;
  stopConnecting(placed.callSid);
  placed = null;
  setWebrtcConnectedHandler(null);
};

/** Calls that the user makes through the Arqos server. */
export const arqosOutboundActions = {
  /**
   * Calls the contact of a conversation by a line of its inbox. Shows its own notices, except when
   * another call is in progress or when the server offers another line: then the caller asks the
   * user, and may start again at once, because nothing of this call is left. Ending it before it
   * rings is upstream's `cancelPlacingCall`; from then on, any end of the call itself.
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
      if (outboundEnd.isLookingUp(params)) {
        notify(`${TEXTS}.PREVIOUS_ENDING`);
        return 'busy';
      }
      const placement = place(params, { dispatch: dispatch as AppDispatch, getState });
      // A logout waits for it, so that a call placed meanwhile can still be ended.
      trackActionDrain(placement);
      return placement;
    },
  ),
  requestPermission,
};
