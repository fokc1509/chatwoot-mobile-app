import { randomUUID } from 'expo-crypto';

import i18n from '@/i18n';
import {
  classifyArqosRtcError,
  type ArqosRtcErrorKind,
} from '@/services/voice/arqos/arqosCallErrors';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosRtcState } from '@/services/voice/arqos/arqosCallTypes';
import { fixAnswerSetup } from '@/services/voice/arqos/arqosOutbound';
import { wzzOfferOptions } from '@/services/voice/callDebug';
import { callEngine } from '@/services/voice/callEngine';
import { isMicrophoneDeniedError } from '@/services/voice/callErrors';
import { callLogger } from '@/services/voice/callLogger';
import type { SystemCallEndReason } from '@/services/voice/chatwootCalls';
import { trackActionDrain } from '@/services/voice/pendingJoins';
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
import { selectActiveCall, selectAudioRoute, selectIsSpeakerOn } from './callSelectors';
import { clearActiveCall, clearLocalCall, setCallActive } from './callSlice';
import type { IceServer, LiveCall } from './callTypes';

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
// iOS only gives an answer 45 s in all.
const CLAIM_LOOKUP_LIMIT_MS = 15_000;
// The server also takes the call without the connection, which then has more time to complete.
const CONNECTION_WAIT_MS = 3_000;
// The `accept` must still arrive during the turn.
const ACCEPT_MARGIN_MS = 1_000;
// With less than this left of the turn, the offer would use it up.
const ACCEPT_FIRST_MS = 4_000;
const POLL_MS = 200;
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
// ZuckZap may have answered a call whose `accept` gets a 422.
const AFTER_ACCEPT: RequestByError = { rejected: 'terminate' };

const ALREADY_ENDED: JoinCallResult = { status: 'already_ended' };

type ClaimState = 'claimed' | 'unnamed' | 'ringing' | 'gone' | 'unknown';

/**
 * What the conversation says after an `accept` of unknown outcome: 3 tries, 3 s apart, 15 s in all.
 * `claimed` only when this device took the call: the user may have answered it on the web panel.
 * `unnamed` when the user has it, and the server did not record from where.
 * `ringing` only when nothing after that answer is unknown.
 */
export const findClaim = async (call: LiveCall, getState: () => RootState): Promise<ClaimState> => {
  const { conversationDisplayId, callSid, accountId } = call;
  const userId = selectUserId(getState());
  if (!conversationDisplayId || !userId) return 'unknown';
  let isOver = false;
  const isStopped = () => isOver || selectUserId(getState()) !== userId;

  const lookUp = async (): Promise<ClaimState> => {
    const deviceId = await getSubscriptionDeviceId().catch(() => undefined);
    let isRinging = false;
    for (let attempt = 1; attempt <= CLAIM_LOOKUP_TRIES; attempt += 1) {
      /* eslint-disable no-await-in-loop */
      if (attempt > 1) await new Promise(resolve => setTimeout(resolve, CLAIM_LOOKUP_INTERVAL_MS));
      if (isStopped()) return 'unknown';
      try {
        const state = await ArqosCallService.callState(conversationDisplayId, accountId);
        if (isStopped()) return 'unknown';
        const isMine = state.call_sid === callSid && Number(state.call_agent_id) === userId;
        callLogger.debug(`arqos wzz lookup: ${isMine ? state.call_status : 'not mine'}`, callSid);
        if (isMine && state.call_status === 'in-progress') {
          // Null, unlike a missing key, is the web panel.
          if (state.call_device_id === undefined) return 'unnamed';
          return deviceId && state.call_device_id === deviceId ? 'claimed' : 'gone';
        }
        if (!isMine || state.call_status !== 'ringing') return 'gone';
        // The `accept` may still be on its way.
        isRinging = true;
      } catch (error) {
        isRinging = false;
        callLogger.debug(`arqos wzz lookup: failed (${getHttpStatus(error)})`, callSid);
      }
      /* eslint-enable no-await-in-loop */
    }
    return isRinging ? 'ringing' : 'unknown';
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<ClaimState>(resolve => {
    timer = setTimeout(() => resolve('unknown'), CLAIM_LOOKUP_LIMIT_MS);
  });
  return Promise.race([lookUp(), limit]).finally(() => {
    isOver = true;
    clearTimeout(timer);
  });
};

/**
 * Closing an engine session makes the phone leave the speaker, which reaches the store like a
 * choice of the user. Follows the route from before that; the returned function stops, and tells
 * whether the speaker must be turned on again. Only a second change of route is the user's.
 */
const followSpeaker = (getState: () => RootState) => {
  const wasOn = selectIsSpeakerOn(getState());
  let fallback: string | undefined;
  let isChosen = false;
  const look = () => {
    const { current } = selectAudioRoute(getState());
    if (!fallback && current === 'speaker') return;
    fallback ??= current;
    if (current !== fallback) isChosen = true;
  };
  const timer = setInterval(look, POLL_MS);
  return () => {
    clearInterval(timer);
    look();
    return wasOn && !!fallback && !isChosen;
  };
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
      }, POLL_MS);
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
  // What was sent to the converter for that session, and its answer once it is being applied.
  let sent: { sdp: string; offerId: string } | undefined;
  let applying: Promise<void> | undefined;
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

  /** Sends the offer in `sent` and applies its answer; false once `isWanted` says no. */
  const exchange = async (
    { sdp, offerId }: NonNullable<typeof sent>,
    isWanted: () => boolean,
    deadline: number,
  ): Promise<boolean> => {
    step = 'rtc_offer';
    const answer = await ArqosCallService.rtcOffer(
      target().inboxId,
      callSid,
      sdp,
      accountId,
      deadline,
      () => isWanted() && Date.now() < deadline,
      offerId,
    );
    if (!isWanted()) return false;
    step = 'answer';
    applying = callEngine.whatsapp.applyAnswer(fixAnswerSetup(answer));
    await applying;
    return isWanted();
  };

  /** Connects this device to the converter; false once `isWanted` says no. */
  const connectConverter = async (
    iceServers: IceServer[],
    isWanted: () => boolean,
    deadline: number,
    onConnected: () => void,
  ): Promise<boolean> => {
    step = 'offer';
    sent = undefined;
    applying = undefined;
    const offering = callEngine.whatsapp.createOffer(iceServers, wzzOfferOptions());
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
    sent = { sdp, offerId: randomUUID() };
    return exchange(sent, isWanted, deadline);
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
      // The server may also have claimed the call before it failed.
      if (kind !== 'unsettled' && kind !== 'failed') return close(kind, AFTER_ACCEPT[kind]);
      const lookup = findClaim(call, getState).then(state => {
        if (state !== 'unnamed') return state;
        // After a failure, the server stopped before it recorded this device.
        return kind === 'failed' ? state : 'gone';
      });
      const found = isAbandoned() ? undefined : await unlessAbandoned(lookup);
      if (isAbandoned()) {
        // Goes on in the background, so that another call can be answered.
        trackActionDrain(
          lookup.then(async result => {
            if (result === 'claimed' || result === 'unnamed') {
              await context.request('terminate', call);
            }
            if (result === 'ringing') await context.request('pass', call);
          }),
        );
        return close('unsettled');
      }
      if (found === 'gone') return close('gone');
      if (found === 'unnamed') return close('failed', 'terminate');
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

  /** For an active call whose connection could not be made. */
  const failActive = async (error: unknown) => {
    if (!isCurrent()) return;
    logError(`active ${step}`, error);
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
  };

  /** For an active call without a connection at the converter. Its time limit is already set. */
  const connectActive = async (deadline: number) => {
    const mustRestoreSpeaker = followSpeaker(getState);
    try {
      // The loss of the old connection would end the call.
      await context.releaseMedia();
      if (!isCurrent()) return;
      const iceServers = await fetchServers();
      if (!isCurrent()) return;
      const isDone = await connectConverter(iceServers, isCurrent, deadline, () =>
        context.stopConnecting(callSid),
      );
      if (!isDone) return;
      // A new engine session forgets them.
      if (mustRestoreSpeaker()) await callEngine.setSpeaker(true).catch(() => {});
      await keepAudioChoices(getState);
    } catch (error) {
      await failActive(error);
    } finally {
      mustRestoreSpeaker();
    }
  };

  /**
   * For an active call accepted while its offer was on its way: a new offer would compete with that
   * one, so the same one is repeated, which the server answers alike.
   */
  const finishConnection = async (deadline: number) => {
    try {
      if (applying) await applying;
      else if (sent) await exchange(sent, isCurrent, deadline);
    } catch (error) {
      await failActive(error);
    }
  };

  /** Connects before the claim; false when too little of the turn is left for that. */
  const prepare = async (iceServers: IceServer[]): Promise<boolean> => {
    const timeToConnect = ringExpiresAt - ACCEPT_FIRST_MS - Date.now();
    if (timeToConnect < 0) return false;
    let isLate = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<false>(resolve => {
      timer = setTimeout(() => {
        isLate = true;
        resolve(false);
      }, timeToConnect);
    });
    const connecting = connectConverter(
      iceServers,
      () => !isLate && !isAbandoned(),
      ringExpiresAt,
      () => {
        isConnected = true;
        context.stopConnecting(callSid);
        endWait();
      },
    );
    try {
      return await Promise.race([connecting, late]);
    } finally {
      clearTimeout(timer);
    }
  };

  log('started');
  let isPrepared: boolean;
  try {
    // First what can fail or take long for reasons of this device: the call can still be passed on.
    // The converter knows the connection by the device id.
    await getSubscriptionDeviceId();
    const iceServers = await fetchServers();
    if (isAbandoned()) return await leave();
    step = 'microphone';
    await ensureMicrophonePermission();
    if (isAbandoned()) return await leave();
    isPrepared = await prepare(iceServers);
    if (isPrepared) await waitForConnection();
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
  if (isPrepared && webrtcEngine.hasConnectionFailed()) return close('failed', 'pass');
  if (!isPrepared) log('accept first');

  const claimed = await claim();
  if (typeof claimed !== 'string') return claimed;

  // An offer whose answer never got here may be unknown to the server: that is no lost connection.
  const mustOffer = applying ? claimed === 'none' : !sent;
  if (mustOffer) {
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
  if (!isPrepared) finishConnection(Date.now() + AUDIO_LIMIT_MS);
  await keepAudioChoices(getState);
  return { status: 'joined' };
};
