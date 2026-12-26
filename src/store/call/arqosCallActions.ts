import { createAsyncThunk } from '@reduxjs/toolkit';

import i18n from '@/i18n';
import { classifyArqosCallError, isUnsettledRequest } from '@/services/voice/arqos/arqosCallErrors';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosCallState } from '@/services/voice/arqos/arqosCallTypes';
import { callEngine } from '@/services/voice/callEngine';
import { isMicrophoneDeniedError } from '@/services/voice/callErrors';
import { callLogger } from '@/services/voice/callLogger';
import { endSystemCall, type SystemCallEndReason } from '@/services/voice/chatwootCalls';
import { isJoinCancelled, isSessionClosing } from '@/services/voice/pendingJoins';
import { setWebrtcConnectedHandler, webrtcEngine } from '@/services/voice/webrtcEngine';
import type { RootState } from '@/store';
import { selectCurrentUserAccountId, selectUserId } from '@/store/auth/authSelectors';
import { getHttpStatus } from '@/utils/httpUtils';
import { showToast } from '@/utils/toastUtils';

import { isBeingAnswered } from './arqosCallEvents';
import { arqosCallLookup } from './arqosCallLookup';
import { isInSelectedAccount } from './arqosCallSelectors';
import { endedSystemCalls } from './arqosEndedSystemCalls';
import { callActions, keepAudioChoices, type JoinCallResult } from './callActions';
import {
  selectActiveCall,
  selectCalls,
  selectIsJoining,
  selectLocalCallSid,
  selectPlacingCall,
} from './callSelectors';
import {
  clearActiveCall,
  clearLocalCall,
  dismissCall,
  markCallDismissed,
  markLocalCall,
  removeCall,
  setCallActive,
  setIsJoining,
} from './callSlice';
import type { LiveCall } from './callTypes';

// A timer may fire slightly before the deadline it was set for.
const DEADLINE_TOLERANCE_MS = 250;

const LOOKUP_TRIES = 3;
const LOOKUP_INTERVAL_MS = 3_000;
const CONNECT_TIMEOUT_MS = 20_000;

const CONNECT_FAILED = 'CONVERSATION.CALLS.ARQOS.CONNECT_FAILED';

const findArqosCall = (state: RootState, callSid: string) =>
  selectCalls(state).find(call => call.callSid === callSid && call.backend === 'arqos');

/** A call made by the user. */
export const findOutboundCall = (state: RootState, callSid: string) => {
  const call = findArqosCall(state, callSid);
  return call?.callDirection === 'outbound' ? call : undefined;
};

const notify = (key: string) => showToast({ message: i18n.t(key) });

type CallTarget = Pick<LiveCall, 'callSid' | 'inboxId' | 'accountId' | 'conversationDisplayId'>;

type CallRequest = 'accept' | 'pass' | 'terminate';

// The call is over, or goes on, whatever the server answers: nothing to tell the user.
export const requestQuietly = async (request: CallRequest, call: CallTarget) => {
  if (!call.inboxId) return;
  try {
    await ArqosCallService[request](call.inboxId, call.callSid, call.accountId);
    callLogger.debug(`arqos ${request}: done`, call.callSid);
  } catch (error) {
    callLogger.debug(`arqos ${request}: failed (${getHttpStatus(error)})`, call.callSid);
  }
};

/** Sends `pass`. A push may not name the inbox; the pending list does while the call rings. */
export const passQuietly = async (call: CallTarget) => {
  const inboxId = call.inboxId ?? (await arqosCallLookup.findInboxId(call.callSid, call.accountId));
  await requestQuietly('pass', { ...call, inboxId });
};

/** The server still rings the contact for a call made by a user. */
export const isOutboundRinging = (state: ArqosCallState) =>
  state.call_direction === 'outbound' && state.call_status === 'ringing';

/**
 * For a request whose outcome is unknown: reads the call kept in the conversation until `settle`
 * returns true, at most three times. Stops when the user signs out.
 */
export const lookUpCallState = async (
  { conversationDisplayId, accountId }: Pick<CallTarget, 'conversationDisplayId' | 'accountId'>,
  getState: () => RootState,
  settle: (state: ArqosCallState, isThisUsers: boolean) => Promise<boolean>,
) => {
  const userId = selectUserId(getState());
  if (!conversationDisplayId || !userId) return;
  for (let attempt = 1; attempt <= LOOKUP_TRIES; attempt += 1) {
    /* eslint-disable no-await-in-loop */
    if (attempt > 1) await new Promise(resolve => setTimeout(resolve, LOOKUP_INTERVAL_MS));
    if (selectUserId(getState()) !== userId) return;
    try {
      const state = await ArqosCallService.callState(conversationDisplayId, accountId);
      if (await settle(state, Number(state.call_agent_id) === userId)) return;
    } catch (error) {
      callLogger.debug(`arqos call lookup: failed (${getHttpStatus(error)})`, '-');
    }
    /* eslint-enable no-await-in-loop */
  }
};

/**
 * For a claim whose outcome is unknown: the server may have given the call to this user, and then
 * nobody else can end it. Ending it unchecked could hang up on a contact who still rings.
 */
export const endIfClaimed = (call: CallTarget, getState: () => RootState) =>
  lookUpCallState(call, getState, async (state, isThisUsers) => {
    const isMine = state.call_sid === call.callSid && isThisUsers;
    callLogger.debug(
      `arqos claim lookup: ${isMine ? state.call_status : 'not mine'}`,
      call.callSid,
    );
    // A call made by the user is theirs while it rings too.
    if (isMine && (state.call_status === 'in-progress' || isOutboundRinging(state))) {
      await requestQuietly('terminate', call);
      return true;
    }
    // Still ringing here: the claim may be on its way.
    return !isMine || state.call_status !== 'ringing';
  });

// The call whose audio has not connected yet: a claimed one, or one this user made.
let connecting: { callSid: string; timer: ReturnType<typeof setTimeout> } | null = null;

const isConnecting = (callSid: string) => connecting?.callSid === callSid;

/** Drops the limit on the time a call has to connect. */
export const stopConnecting = (callSid: string) => {
  if (!connecting || !isConnecting(callSid)) return;
  clearTimeout(connecting.timer);
  connecting = null;
};

/** Sets that limit, in place of an earlier one. */
export const startConnecting = (
  callSid: string,
  onTimeout: () => void,
  limitMs = CONNECT_TIMEOUT_MS,
) => {
  if (connecting) stopConnecting(connecting.callSid);
  const timer = setTimeout(() => {
    stopConnecting(callSid);
    onTimeout();
  }, limitMs);
  connecting = { callSid, timer };
};

/** Calls that the Arqos server controls; upstream's thunks delegate to these. */
export const arqosCallActions = {
  /**
   * Shows its own notices, so a failure resolves instead of rejecting. The exception is a denied
   * microphone, which rejects for upstream's prompt.
   */
  join: createAsyncThunk<JoinCallResult, string, { state: RootState }>(
    'calls/arqosJoin',
    async (callSid, { getState, dispatch }) => {
      if (selectIsJoining(getState())) return { status: 'locked' };
      if (isSessionClosing()) return { status: 'already_ended' };
      const found = findArqosCall(getState(), callSid);
      // There is nothing to answer in a call made by the user.
      if (!found || found.callDirection === 'outbound') return { status: 'already_ended' };
      const withAccount = (entry: LiveCall) => ({
        ...entry,
        accountId: entry.accountId ?? selectCurrentUserAccountId(getState()) ?? undefined,
      });
      let call = withAccount(found);
      const log = (step: string) => callLogger.debug(`arqos join: ${step}`, callSid);

      let media: number | undefined;
      const releaseMedia = async () => {
        if (media !== undefined) await callEngine.hangup('whatsapp', media).catch(() => {});
      };
      // Withdrawn, ended or given up by the user while the answer was on its way.
      const isAbandoned = () => isJoinCancelled(callSid) || !findArqosCall(getState(), callSid);
      // Before the removal, which would show the call as ended by the contact. The native side
      // only takes the first reason.
      const endOnSystem = (reason: SystemCallEndReason) => {
        const systemUuid = findArqosCall(getState(), callSid)?.systemUuid;
        if (!systemUuid) return;
        endedSystemCalls.add(systemUuid);
        endSystemCall(systemUuid, reason);
      };
      const drop = async (noticeKey?: string, reason: SystemCallEndReason = 'failed') => {
        endOnSystem(reason);
        dispatch(dismissCall(callSid));
        dispatch(clearLocalCall(callSid));
        if (noticeKey) notify(noticeKey);
        await releaseMedia();
      };

      // Reported by the phone for an account that is not the selected one: its offer cannot be asked
      // for. Not dismissed, so that it rings again if the user switches in time.
      if (!found.sdpOffer && !isInSelectedAccount(getState(), found)) {
        log('call of another account');
        endOnSystem('failed');
        dispatch(removeCall(callSid));
        dispatch(clearLocalCall(callSid));
        notify('CONVERSATION.CALLS.ARQOS.OTHER_ACCOUNT');
        return { status: 'already_ended' };
      }

      log('started');
      // From here the ring deadline no longer removes the call.
      dispatch(setIsJoining(callSid));
      try {
        if (!found.sdpOffer) {
          log('waiting for the offer');
          let notice: string | undefined;
          try {
            const result = await arqosCallLookup.complete({ dispatch, getState }, callSid);
            if (result === 'gone') notice = 'CONVERSATION.CALLS.ARQOS.GONE';
          } catch (error) {
            const kind = classifyArqosCallError(error);
            if (kind === 'forbidden') notice = 'ERRORS.NOT_ALLOWED';
            else if (kind !== 'session') notice = CONNECT_FAILED;
            if (!isJoinCancelled(callSid)) {
              endOnSystem('failed');
              dispatch(dismissCall(callSid));
            }
          }
          const completed = findArqosCall(getState(), callSid);
          // Given up here, or the session ended: the user needs no notice.
          if (isJoinCancelled(callSid)) notice = undefined;
          if (isJoinCancelled(callSid) || !completed?.sdpOffer) {
            log('no offer to answer');
            dispatch(clearLocalCall(callSid));
            if (notice) notify(notice);
            return { status: 'already_ended' };
          }
          call = withAccount(completed);
        }
        if (selectPlacingCall(getState())) await dispatch(callActions.cancelPlacingCall());
        await dispatch(callActions.releaseLocalCall(callSid));
        if (isAbandoned()) return { status: 'already_ended' };
        dispatch(markLocalCall(callSid));

        let claimed = false;
        let connected = false;
        let confirmed = false;
        const confirmWhenReady = () => {
          if (!claimed || !connected || confirmed) return;
          confirmed = true;
          requestQuietly('accept', call);
        };

        try {
          const { inboxId, sdpOffer, iceServers } = call;
          if (!inboxId || !sdpOffer) throw new Error('Call has no offer to answer');
          // Asks for the microphone before anything else.
          const answering = callEngine.whatsapp.createAnswer(sdpOffer, iceServers);
          media = callEngine.session();
          setWebrtcConnectedHandler(() => {
            // The handler outlives this call; a newer session is not ours to confirm.
            if (callEngine.session() !== media) return;
            log('audio connected');
            connected = true;
            stopConnecting(callSid);
            confirmWhenReady();
          });
          const sdpAnswer = await answering;
          if (!isAbandoned()) {
            log('answer created');
            try {
              await ArqosCallService.preAccept(inboxId, callSid, sdpAnswer, call.accountId);
              claimed = true;
            } catch (error) {
              const isUnsettled = isUnsettledRequest(error);
              if (isAbandoned()) {
                if (!isUnsettled) throw error;
                log('abandoned (claim unsettled)');
                endIfClaimed(call, getState);
                await drop();
                return { status: 'already_ended' };
              }
              const kind = classifyArqosCallError(error);
              log(`claim refused: ${kind} (${getHttpStatus(error)})`);
              if (isUnsettled) endIfClaimed(call, getState);
              await drop(
                {
                  gone: 'CONVERSATION.CALLS.ARQOS.GONE',
                  forbidden: 'ERRORS.NOT_ALLOWED',
                  failed: CONNECT_FAILED,
                  session: undefined,
                }[kind],
                kind === 'gone' ? 'answered_elsewhere' : 'failed',
              );
              return { status: kind === 'gone' ? 'answered_elsewhere' : 'already_ended' };
            }
          }
        } catch (error) {
          if (!isAbandoned()) {
            log(`audio failed: ${(error as Error)?.name}`);
            if (isMicrophoneDeniedError(error)) {
              await releaseMedia();
              dispatch(clearLocalCall(callSid));
              throw error;
            }
            await drop(CONNECT_FAILED);
            // Not claimed: ending it would hang up on a contact the next agent can still answer.
            await requestQuietly('pass', call);
            return { status: 'already_ended' };
          }
        }

        if (isAbandoned()) {
          log(`abandoned (claimed: ${claimed})`);
          if (claimed) {
            await drop();
            await requestQuietly('terminate', call);
          } else {
            // If the user gave up, the call stays for upstream to reject it, which passes it on.
            await releaseMedia();
            dispatch(clearLocalCall(callSid));
          }
          return { status: 'already_ended' };
        }

        // Upstream ends a lost connection only for an active call, and the engine reports it once.
        if (webrtcEngine.hasConnectionFailed()) {
          log('audio failed before the claim returned');
          await drop(CONNECT_FAILED);
          await requestQuietly('terminate', call);
          return { status: 'already_ended' };
        }

        log('claimed');
        dispatch(setCallActive(callSid));
        if (!connected) {
          startConnecting(callSid, () => {
            const isCurrent = selectActiveCall(getState())?.callSid === callSid;
            if (!isCurrent || callEngine.session() !== media) return;
            log('audio did not connect in time');
            notify(CONNECT_FAILED);
            dispatch(arqosCallActions.end(callSid));
          });
        }
        confirmWhenReady();
        await keepAudioChoices(getState);
        return { status: 'joined' };
      } finally {
        dispatch(setIsJoining(false));
      }
    },
  ),

  /**
   * Hands the turn to the next agent. It is over for this user even if the request fails. Upstream
   * also rejects calls made by the user through here: those end, since a `pass` would make the
   * server run the inbound queue for them.
   */
  pass: createAsyncThunk<void, string, { state: RootState }>(
    'calls/arqosPass',
    async (callSid, { getState, dispatch }) => {
      const call = findArqosCall(getState(), callSid);
      if (!call) return;
      if (call.callDirection === 'outbound') {
        await dispatch(arqosCallActions.end(callSid)).unwrap();
        return;
      }
      if (selectLocalCallSid(getState()) === callSid) {
        await callEngine.hangup('whatsapp').catch(() => {});
        dispatch(clearLocalCall(callSid));
      }
      dispatch(dismissCall(callSid));
      arqosCallLookup.settle(callSid);
      await passQuietly(call);
    },
  ),

  /**
   * Ends the active call; with a `callSid`, only when that is the active one or a call made by the
   * user, which can end at any stage.
   */
  end: createAsyncThunk<void, string | undefined, { state: RootState }>(
    'calls/arqosEnd',
    async (callSid, { getState, dispatch }) => {
      const active = selectActiveCall(getState());
      const call =
        callSid && active?.callSid !== callSid ? findOutboundCall(getState(), callSid) : active;
      if (call?.backend !== 'arqos') return;
      const ownsMedia = call.isActive || selectLocalCallSid(getState()) === call.callSid;
      // Upstream ends a lost connection through here, without a notice.
      if (isConnecting(call.callSid) && webrtcEngine.hasConnectionFailed()) notify(CONNECT_FAILED);
      stopConnecting(call.callSid);
      const ending = requestQuietly('terminate', call);
      if (call.isActive) dispatch(markCallDismissed(call.callSid));
      else dispatch(dismissCall(call.callSid));
      if (ownsMedia) dispatch(clearActiveCall());
      dispatch(clearLocalCall(call.callSid));
      if (ownsMedia) await callEngine.hangup('whatsapp').catch(() => {});
      await ending;
    },
  ),

  /** The turn ran out: the server moves the queue on its own. */
  expire: createAsyncThunk<void, string, { state: RootState }>(
    'calls/arqosExpire',
    async (callSid, { getState, dispatch }) => {
      const call = findArqosCall(getState(), callSid);
      if (!call || call.isActive || isBeingAnswered(getState(), callSid)) return;
      if ((call.ringExpiresAt ?? 0) - Date.now() > DEADLINE_TOLERANCE_MS) return;
      callLogger.debug('arqos ring expired', callSid);
      dispatch(removeCall(callSid));
    },
  ),
};
