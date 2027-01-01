import { randomUUID } from 'expo-crypto';

import i18n from '@/i18n';
import { isUnsettledRtcRequest } from '@/services/voice/arqos/arqosCallErrors';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { CallLine } from '@/services/voice/arqos/arqosCallTypes';
import { fixAnswerSetup } from '@/services/voice/arqos/arqosOutbound';
import { noteReconnect, wzzOfferOptions } from '@/services/voice/callDebug';
import { callEngine } from '@/services/voice/callEngine';
import { callLogger } from '@/services/voice/callLogger';
import { watchNetwork, type NetworkState } from '@/services/voice/networkChanges';
import type { ConnectionWatcher } from '@/services/voice/webrtcEngine';
import type { AppDispatch, RootState } from '@/store';
import { selectCurrentUserAccountId, selectUserId } from '@/store/auth/authSelectors';
import { getHttpStatus } from '@/utils/httpUtils';
import { showToast } from '@/utils/toastUtils';

import { lineRtcConfig } from './arqosConverter';
import { reconnectEnded, reconnectStarted } from './arqosReconnectSlice';
import { followSpeaker, hasLeftSpeakerSince } from './arqosSpeaker';
import { selectCalls, selectIsMuted, selectIsOnHold, selectIsSpeakerOn } from './callSelectors';

// Callbacks, so that this module does not import arqosCallActions back.
export type WzzWatchOptions = {
  call: { callSid: string; inboxId: number; accountId: number | undefined; line?: CallLine };
  dispatch: AppDispatch;
  getState: () => RootState;
  /** Drops the limit on the time the audio has to connect: the 20 s here replace it. */
  stopAudioLimit: () => void;
  /** The converter answered an offer of a reconnect. */
  onAnswered?: () => void;
  /** Closes the call here, without a request. */
  closeEnded: () => void;
  /** Ends the call, which sends `terminate`. */
  endCall: () => void;
};

// From the loss to the end of the call.
const RECONNECT_LIMIT_MS = 20_000;
// WebRTC often recovers from a disconnection by itself.
const DISCONNECTED_GRACE_MS = 2_000;
const RETRY_DELAY_MS = 1_000;
// ICE alone could take longer than the whole limit to report `failed`.
const CONNECT_LIMIT_MS = 8_000;

type Timer = ReturnType<typeof setTimeout>;
type Loss = {
  deadline: number;
  limitTimer: Timer;
  /** The 2 s of a disconnection, or the wait for the next attempt. */
  waitTimer?: Timer;
  /** Set while reconnecting: stops following the speaker, and tells if it must be restored. */
  stopSpeaker?: () => boolean;
  /** Whether the call can go on with the current connection, should it connect. */
  canKeepConnection: boolean;
};
type Attempt = {
  step: 'config' | 'offer' | 'rtc_offer' | 'answer' | 'connection';
  /** Cancels its offer request, which could reach the converter after a newer one. */
  request: AbortController;
  timer?: Timer;
};

let stopCurrent: (() => void) | null = null;

/**
 * After it, a call that goes on has neither the engine's 4 s hang-up nor the 20 s limit from here:
 * the caller must hang up or watch it again.
 */
export const stopWatchingWzzCall = () => stopCurrent?.();

/**
 * Keeps the current engine session of a claimed call connected, until it is released. The call must
 * already be in the store.
 */
export const watchWzzCall = (options: WzzWatchOptions) => {
  stopWatchingWzzCall();
  const { dispatch, getState } = options;
  const { callSid, inboxId, line } = options.call;
  const accountId = options.call.accountId ?? selectCurrentUserAccountId(getState());
  const userId = selectUserId(getState());
  const session = callEngine.session();
  const firstConnection = callEngine.connection();
  const log = (step: string) => callLogger.debug(`reconnect: ${step}`, callSid);

  let isStopped = false;
  let isOnline = true;
  let connectionState: Parameters<ConnectionWatcher>[0] = 'new';
  let loss: Loss | null = null;
  // The latest; null while waiting for the next one.
  let attempt: Attempt | null = null;
  let unsubscribe = () => {};

  const abandonAttempt = () => {
    const abandoned = attempt;
    attempt = null;
    clearTimeout(abandoned?.timer);
    abandoned?.request.abort();
    clearTimeout(loss?.waitTimer);
  };

  /** Returns whether the speaker must be turned on again. */
  const endLoss = (): boolean => {
    abandonAttempt();
    if (!loss) return false;
    const { limitTimer, stopSpeaker } = loss;
    loss = null;
    clearTimeout(limitTimer);
    if (!stopSpeaker) return false;
    dispatch(reconnectEnded());
    return stopSpeaker();
  };

  const stop = () => {
    if (isStopped) return;
    isStopped = true;
    if (stopCurrent === stop) stopCurrent = null;
    unsubscribe();
    endLoss();
  };

  /** False once the call is no longer this one's to keep, which also stops everything. */
  const isCallCurrent = () => {
    if (isStopped) return false;
    const isCurrent =
      callEngine.session() === session &&
      selectUserId(getState()) === userId &&
      selectCalls(getState()).some(call => call.callSid === callSid);
    if (!isCurrent) stop();
    return isCurrent;
  };

  const giveUp = () => {
    if (!isCallCurrent()) return;
    log('gave up');
    stop();
    showToast({ message: i18n.t('CONVERSATION.CALLS.ARQOS.CONNECTION_LOST') });
    options.endCall();
  };

  /** Gives up once the time is over: the system may have held the app, and with it the timers. */
  const isTimeOver = () => {
    if (!loss || Date.now() < loss.deadline) return false;
    giveUp();
    return true;
  };

  const finish = async () => {
    log('done');
    const lostAt = loss ? loss.deadline - RECONNECT_LIMIT_MS : Date.now();
    noteReconnect(Date.now() - lostAt);
    const mustRestoreSpeaker = endLoss();
    // Not `keepAudioChoices`: the store may still show a speaker that the user has just left.
    await callEngine.setMuted(selectIsMuted(getState())).catch(() => {});
    if (selectIsOnHold(getState())) await callEngine.setHold(true).catch(() => {});
    if (!isCallCurrent() || hasLeftSpeakerSince(lostAt, firstConnection)) return;
    if (mustRestoreSpeaker || selectIsSpeakerOn(getState())) {
      await callEngine.setSpeaker(true).catch(() => {});
    }
  };

  const retryLater = () => {
    abandonAttempt();
    if (!loss || isTimeOver()) return;
    // The return of the network starts the next one.
    if (isOnline) loss.waitTimer = setTimeout(tryToConnect, RETRY_DELAY_MS);
  };

  /** Never logs the error itself, which carries the SDP. */
  const fail = (step: Attempt['step'], error: unknown) => {
    const status = getHttpStatus(error);
    log(`failed (${status ?? step})`);
    // Includes the failures of this device, which have no status.
    if (isUnsettledRtcRequest(error)) {
      retryLater();
    } else if (step === 'rtc_offer' && status === 409) {
      // Over, or taken elsewhere: a `terminate` could end someone else's call.
      stop();
      options.closeEnded();
    } else {
      giveUp();
    }
  };

  const connect = async ({ deadline }: Loss) => {
    const own: Attempt = { step: 'config', request: new AbortController() };
    attempt = own;
    let connection: number | undefined;
    const isWanted = () =>
      attempt === own &&
      isCallCurrent() &&
      (connection === undefined || callEngine.connection() === connection);

    try {
      if (!accountId) throw new Error('Call has no account');
      const config = await lineRtcConfig({ inboxId, accountId, line });
      if (!isWanted() || isTimeOver()) return;
      if (!config.enabled) {
        log('failed (no converter)');
        giveUp();
        return;
      }

      own.step = 'offer';
      const oldConnection = callEngine.connection();
      const offering = callEngine.whatsapp.replaceConnection(config.iceServers, wzzOfferOptions());
      connection = callEngine.connection();
      // Still the same one after a refusal, and then it may recover.
      if (connection !== oldConnection) {
        if (loss) loss.canKeepConnection = false;
        connectionState = 'new';
      }
      const sdp = await offering;
      if (!isWanted() || isTimeOver()) return;

      own.step = 'rtc_offer';
      log('offer');
      const answer = await ArqosCallService.rtcOffer(
        inboxId,
        callSid,
        sdp,
        accountId,
        deadline,
        isWanted,
        // A new connection is always a new offer.
        randomUUID(),
        own.request.signal,
      );
      if (!isWanted() || isTimeOver()) return;

      own.step = 'answer';
      await callEngine.whatsapp.applyAnswer(fixAnswerSetup(answer));
      if (!isWanted() || isTimeOver()) return;
    } catch (error) {
      if (isWanted()) fail(own.step, error);
      return;
    }

    own.step = 'connection';
    if (loss) loss.canKeepConnection = true;
    log('answered');
    own.timer = setTimeout(() => {
      if (!isWanted()) return;
      log('failed (no connection)');
      retryLater();
    }, CONNECT_LIMIT_MS);
    try {
      options.onAnswered?.();
    } catch {
      log('failed (answer callback)');
    }
    // The callback may have ended the call.
    if (!isWanted()) return;
    // It may have connected, or failed, before the answer was fully applied.
    if (connectionState !== 'new') onConnection(connectionState);
  };

  const tryToConnect = () => {
    if (!isCallCurrent() || !loss || isTimeOver()) return;
    if (isOnline) connect(loss);
  };

  const openLoss = (): Loss => {
    log('lost');
    return {
      deadline: Date.now() + RECONNECT_LIMIT_MS,
      limitTimer: setTimeout(giveUp, RECONNECT_LIMIT_MS),
      canKeepConnection: true,
    };
  };

  const startReconnecting = () => {
    if (!isCallCurrent() || !loss || isTimeOver()) return;
    clearTimeout(loss.waitTimer);
    loss.stopSpeaker = followSpeaker(getState);
    dispatch(reconnectStarted(callSid));
    options.stopAudioLimit();
    tryToConnect();
  };

  const onConnection: ConnectionWatcher = state => {
    if (state === 'released') {
      stop();
      return;
    }
    if (!isCallCurrent()) return;
    connectionState = state;
    if (state === 'connected') {
      if (!loss?.canKeepConnection) return;
      if (!loss.stopSpeaker) endLoss();
      else if (!isTimeOver()) finish();
    } else if (state === 'disconnected') {
      if (loss) return;
      loss = openLoss();
      loss.waitTimer = setTimeout(startReconnecting, DISCONNECTED_GRACE_MS);
    } else if (state === 'failed' || state === 'closed') {
      loss ??= openLoss();
      if (!loss.stopSpeaker) startReconnecting();
      else if (attempt?.step === 'connection') {
        log(`failed (${state})`);
        retryLater();
      }
    }
  };

  const onNetwork = (now: NetworkState, before: NetworkState | null) => {
    if (isStopped) return;
    isOnline = now.isOnline;
    if (before) {
      if (!now.isOnline && !before.isOnline) return;
      if (now.isOnline === before.isOnline && now.type === before.type) return;
    } else if (now.isOnline) return;
    if (!isCallCurrent()) return;
    loss ??= openLoss();
    // Bound to the network that is gone.
    loss.canKeepConnection = false;
    if (!loss.stopSpeaker) {
      startReconnecting();
      return;
    }
    // Asked for on the network that is gone, the servers would be waited for by the next attempt.
    if (attempt?.step === 'config') ArqosCallService.resetRtcConfig();
    abandonAttempt();
    tryToConnect();
  };

  stopCurrent = stop;
  unsubscribe = watchNetwork(onNetwork);
  // A first report offline is a loss, which may have found the call gone.
  if (isStopped) {
    unsubscribe();
    return;
  }
  // Tells the current state at once, which may be a loss, or that the session is over.
  callEngine.whatsapp.watchConnection(onConnection);
};
