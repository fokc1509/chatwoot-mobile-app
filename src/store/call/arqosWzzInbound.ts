import i18n from '@/i18n';
import {
  classifyArqosRtcError,
  type ArqosRtcErrorKind,
} from '@/services/voice/arqos/arqosCallErrors';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosRtcState } from '@/services/voice/arqos/arqosCallTypes';
import { fixAnswerSetup } from '@/services/voice/arqos/arqosOutbound';
import { callEngine } from '@/services/voice/callEngine';
import { isMicrophoneDeniedError } from '@/services/voice/callErrors';
import { callLogger } from '@/services/voice/callLogger';
import type { SystemCallEndReason } from '@/services/voice/chatwootCalls';
import {
  ensureMicrophonePermission,
  setWebrtcConnectedHandler,
  webrtcEngine,
} from '@/services/voice/webrtcEngine';
import type { AppDispatch, RootState } from '@/store';
import { selectUserId } from '@/store/auth/authSelectors';
import { getHttpStatus } from '@/utils/httpUtils';
import { getSubscriptionDeviceId } from '@/utils/subscriptionDeviceId';
import { showToast } from '@/utils/toastUtils';

import { keepAudioChoices, type JoinCallResult } from './callActions';
import { selectActiveCall } from './callSelectors';
import { clearActiveCall, clearLocalCall, setCallActive } from './callSlice';
import type { LiveCall } from './callTypes';

type ClaimRequest = 'pass' | 'terminate';
type Step = 'device' | 'config' | 'microphone' | 'offer' | 'rtc_offer' | 'answer';

// Passed in, so that this module does not import arqosCallActions back.
export type WzzJoinContext = {
  dispatch: AppDispatch;
  getState: () => RootState;
  isAbandoned: () => boolean;
  /** Tells `drop` and `releaseMedia` which engine session belongs to the call. */
  ownMedia: (session: number) => void;
  releaseMedia: () => Promise<void>;
  drop: (noticeKey?: string, reason?: SystemCallEndReason) => Promise<void>;
  request: (request: ClaimRequest, call: LiveCall) => Promise<void>;
  /** Limits the time the audio has to connect, to `AUDIO_LIMIT_MS`. */
  startConnecting: (callSid: string, onTimeout: () => void) => void;
  stopConnecting: (callSid: string) => void;
  endCall: (callSid: string) => void;
};

const CLAIM_LOOKUP_TRIES = 3;
const CLAIM_LOOKUP_INTERVAL_MS = 3_000;
// The server also takes the call without the connection, which then has more time to complete.
const CONNECTION_WAIT_MS = 3_000;
// The `accept` must still arrive during the turn.
const ACCEPT_MARGIN_MS = 1_000;
// With less than this left of the turn, the offer would use it up.
const ACCEPT_FIRST_MS = 4_000;
const ABANDON_CHECK_MS = 200;
// The same limit as `startConnecting`.
const AUDIO_LIMIT_MS = 20_000;

const CONNECT_FAILED = 'CONVERSATION.CALLS.ARQOS.CONNECT_FAILED';
const NOTICES: Record<ArqosRtcErrorKind, string | undefined> = {
  gone: 'CONVERSATION.CALLS.ARQOS.GONE',
  forbidden: 'ERRORS.NOT_ALLOWED',
  session: undefined,
  rejected: CONNECT_FAILED,
  unsettled: CONNECT_FAILED,
  failed: CONNECT_FAILED,
};

type RequestByError = Partial<Record<ArqosRtcErrorKind, ClaimRequest>>;
// Not claimed: ending it would hang up on a contact the next agent can still answer.
const AFTER_OFFER: RequestByError = { rejected: 'pass', unsettled: 'pass', failed: 'pass' };
// ZuckZap may have answered a call whose `accept` gets a 422. An unsettled one is looked up.
const AFTER_ACCEPT: RequestByError = { rejected: 'terminate', failed: 'pass' };

const ALREADY_ENDED: JoinCallResult = { status: 'already_ended' };

/**
 * What the conversation says after an `accept` without a response: 3 tries, 3 s apart. `claimed`
 * only when this device took the call: the user may have answered it on the web panel.
 */
export const findClaim = async (
  call: LiveCall,
  getState: () => RootState,
): Promise<'claimed' | 'ringing' | 'gone' | 'unknown'> => {
  const { conversationDisplayId, callSid, accountId } = call;
  const userId = selectUserId(getState());
  if (!conversationDisplayId || !userId) return 'unknown';
  const deviceId = await getSubscriptionDeviceId().catch(() => undefined);
  let isRinging = false;
  for (let attempt = 1; attempt <= CLAIM_LOOKUP_TRIES; attempt += 1) {
    /* eslint-disable no-await-in-loop */
    if (attempt > 1) await new Promise(resolve => setTimeout(resolve, CLAIM_LOOKUP_INTERVAL_MS));
    if (selectUserId(getState()) !== userId) return 'unknown';
    try {
      const state = await ArqosCallService.callState(conversationDisplayId, accountId);
      if (selectUserId(getState()) !== userId) return 'unknown';
      const isMine = state.call_sid === callSid && Number(state.call_agent_id) === userId;
      callLogger.debug(`arqos wzz lookup: ${isMine ? state.call_status : 'not mine'}`, callSid);
      const isThisDevice = !!deviceId && state.call_device_id === deviceId;
      if (isMine && state.call_status === 'in-progress' && isThisDevice) return 'claimed';
      if (!isMine || state.call_status !== 'ringing') return 'gone';
      // The `accept` may still be on its way.
      isRinging = true;
    } catch (error) {
      callLogger.debug(`arqos wzz lookup: failed (${getHttpStatus(error)})`, callSid);
    }
    /* eslint-enable no-await-in-loop */
  }
  return isRinging ? 'ringing' : 'unknown';
};

/**
 * Answers a call whose audio goes through the server's converter: the app makes the offer, and
 * `accept` claims the call. Before it, a failure passes the call on; after it, it ends the call.
 */
export const answerWzzCall = async (
  call: LiveCall,
  context: WzzJoinContext,
): Promise<JoinCallResult> => {
  const { dispatch, getState, isAbandoned } = context;
  const { callSid, inboxId, accountId, ringExpiresAt = 0 } = call;
  const log = (step: string) => callLogger.debug(`arqos wzz join: ${step}`, callSid);
  // Never the error itself, which carries the SDP.
  const logError = (step: string, error: unknown) =>
    log(`${step} failed: ${(error as Error)?.name} (${getHttpStatus(error)})`);

  /** The promise's value; undefined once the call is given up. For promises that never reject. */
  const unlessAbandoned = <T>(promise: Promise<T>) =>
    new Promise<T | undefined>(resolve => {
      const timer = setInterval(() => {
        if (isAbandoned()) finish();
      }, ABANDON_CHECK_MS);
      const finish = (value?: T) => {
        clearInterval(timer);
        resolve(value);
      };
      promise.then(finish);
    });

  /** Given up before the claim: a call still in the store is upstream's to reject, i.e. pass on. */
  const leave = async () => {
    log('left before the claim');
    await context.releaseMedia();
    dispatch(clearLocalCall(callSid));
    return ALREADY_ENDED;
  };

  const close = async (
    kind: ArqosRtcErrorKind,
    request?: ClaimRequest,
  ): Promise<JoinCallResult> => {
    const isGone = kind === 'gone';
    log(`closed: ${kind}, ${request ?? 'no request'}`);
    await context.drop(
      isAbandoned() ? undefined : NOTICES[kind],
      isGone ? 'answered_elsewhere' : 'failed',
    );
    if (request) await context.request(request, call);
    return { status: isGone ? 'answered_elsewhere' : 'already_ended' };
  };

  // The engine session that carries the audio.
  let session: number;
  let step = 'device' as Step;

  const target = () => {
    if (!inboxId || !accountId) throw new Error('Call has no inbox or account');
    return { inboxId, accountId };
  };
  const fetchServers = async () => {
    step = 'config';
    const config = await ArqosCallService.rtcConfig(target().inboxId, target().accountId);
    if (!config.enabled) throw new Error('The inbox has no converter');
    return config.iceServers;
  };

  /** Connects this device to the converter; false once `isWanted` says no. */
  const connectConverter = async (
    isWanted: () => boolean,
    deadline: number,
    onConnected: () => void,
  ): Promise<boolean> => {
    const iceServers = await fetchServers();
    if (!isWanted()) return false;
    step = 'offer';
    const offering = callEngine.whatsapp.createOffer(iceServers, { requireRelay: true });
    const offered = callEngine.session();
    session = offered;
    context.ownMedia(offered);
    setWebrtcConnectedHandler(() => {
      // The handler outlives this call; a newer session is not its audio.
      if (callEngine.session() !== offered) return;
      log('audio connected');
      onConnected();
    });
    const sdp = await offering;
    if (!isWanted()) return false;
    step = 'rtc_offer';
    const answer = await ArqosCallService.rtcOffer(
      target().inboxId,
      callSid,
      sdp,
      accountId,
      deadline,
      () => isWanted() && Date.now() < deadline,
    );
    if (!isWanted()) return false;
    step = 'answer';
    await callEngine.whatsapp.applyAnswer(fixAnswerSetup(answer));
    return isWanted();
  };

  let isConnected = false;
  let endWait = () => {};
  const waitForConnection = async () => {
    if (isConnected) return;
    const waiting = new Promise<void>(resolve => {
      endWait = resolve;
    });
    const turnLeft = ringExpiresAt - ACCEPT_MARGIN_MS - Date.now();
    const timer = setTimeout(endWait, Math.max(0, Math.min(CONNECTION_WAIT_MS, turnLeft)));
    await unlessAbandoned(waiting);
    clearTimeout(timer);
  };

  /** Sends `accept`, once. */
  const claim = async (): Promise<ArqosRtcState | JoinCallResult> => {
    let rtc: ArqosRtcState;
    try {
      rtc = await ArqosCallService.acceptRtc(target().inboxId, callSid, accountId);
    } catch (error) {
      const kind = classifyArqosRtcError(error);
      logError('accept', error);
      if (kind !== 'unsettled') {
        if (kind === 'failed' && isAbandoned()) return leave();
        return close(kind, AFTER_ACCEPT[kind]);
      }
      const lookup = findClaim(call, getState);
      const found = isAbandoned() ? undefined : await unlessAbandoned(lookup);
      if (isAbandoned()) {
        // Goes on in the background, so that another call can be answered.
        lookup.then(result => {
          if (result === 'claimed') context.request('terminate', call);
          if (result === 'ringing') context.request('pass', call);
        });
        return close('unsettled');
      }
      if (found === 'gone') return close('gone');
      if (found !== 'claimed') return close('unsettled', found === 'ringing' ? 'pass' : undefined);
      rtc = 'active';
    }
    return isAbandoned() ? close('failed', 'terminate') : rtc;
  };

  const isCurrent = () =>
    selectActiveCall(getState())?.callSid === callSid &&
    callEngine.session() === session &&
    !isAbandoned();

  const endWithNotice = () => {
    // Otherwise the end would give a notice of its own.
    context.stopConnecting(callSid);
    showToast({ message: i18n.t(CONNECT_FAILED) });
    context.endCall(callSid);
  };

  const activate = () => {
    log('claimed');
    dispatch(setCallActive(callSid));
    if (isConnected) return;
    context.startConnecting(callSid, () => {
      if (!isCurrent()) return;
      log('audio did not connect in time');
      endWithNotice();
    });
  };

  /** For an active call without a connection at the converter. Its time limit is already set. */
  const connectActive = async (deadline: number) => {
    try {
      // The loss of the old connection would end the call.
      await context.releaseMedia();
      if (!isCurrent()) return;
      const isDone = await connectConverter(isCurrent, deadline, () =>
        context.stopConnecting(callSid),
      );
      // A new engine session forgets them.
      if (isDone) await keepAudioChoices(getState);
    } catch (error) {
      if (!isCurrent()) return;
      logError(`new ${step}`, error);
      // Over, or answered elsewhere: a `terminate` could end someone else's call.
      if (step === 'rtc_offer' && getHttpStatus(error) === 409) {
        context.stopConnecting(callSid);
        const dropping = context.drop(NOTICES.gone, 'answered_elsewhere');
        dispatch(clearActiveCall());
        await dropping;
        return;
      }
      // Also hangs up a session that the failed offer left open.
      endWithNotice();
    }
  };

  const isAcceptFirst = ringExpiresAt - Date.now() < ACCEPT_FIRST_MS;
  log(isAcceptFirst ? 'started, accept first' : 'started');
  try {
    // The converter knows the connection by it.
    await getSubscriptionDeviceId();
    if (isAcceptFirst) {
      // What can be known to fail is checked while the call can still be passed on.
      await fetchServers();
      if (isAbandoned()) return await leave();
      step = 'microphone';
      await ensureMicrophonePermission();
    } else {
      const isPrepared = await connectConverter(
        () => !isAbandoned(),
        ringExpiresAt,
        () => {
          isConnected = true;
          context.stopConnecting(callSid);
          endWait();
        },
      );
      if (isPrepared) await waitForConnection();
    }
  } catch (error) {
    if (isAbandoned()) return leave();
    logError(step, error);
    if (isMicrophoneDeniedError(error)) {
      await leave();
      throw error;
    }
    const kind = step === 'rtc_offer' ? classifyArqosRtcError(error) : 'failed';
    return close(kind, AFTER_OFFER[kind]);
  }
  if (isAbandoned()) return leave();
  if (!isAcceptFirst && webrtcEngine.hasConnectionFailed()) return close('failed', 'pass');

  const claimed = await claim();
  if (typeof claimed !== 'string') return claimed;

  if (isAcceptFirst || claimed === 'none') {
    log('claimed without a connection');
    // Whatever the old connection reports no longer counts.
    setWebrtcConnectedHandler(null);
    isConnected = false;
    session = callEngine.session();
    activate();
    connectActive(Date.now() + AUDIO_LIMIT_MS);
    return { status: 'joined' };
  }

  // Upstream ends a lost connection only for an active call, and the engine reports it once.
  if (webrtcEngine.hasConnectionFailed()) return close('failed', 'terminate');
  activate();
  await keepAudioChoices(getState);
  return { status: 'joined' };
};
