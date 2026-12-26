import { createAsyncThunk } from '@reduxjs/toolkit';

import i18n from '@/i18n';
import { classifyArqosCallError } from '@/services/voice/arqos/arqosCallErrors';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import { callEngine } from '@/services/voice/callEngine';
import { isMicrophoneDeniedError } from '@/services/voice/callErrors';
import { callLogger } from '@/services/voice/callLogger';
import { isJoinCancelled, isSessionClosing } from '@/services/voice/pendingJoins';
import { setWebrtcConnectedHandler, webrtcEngine } from '@/services/voice/webrtcEngine';
import type { RootState } from '@/store';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import { getHttpStatus, isCanceledError } from '@/utils/httpUtils';
import { showToast } from '@/utils/toastUtils';

import { isBeingAnswered } from './arqosCallEvents';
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

const findArqosCall = (state: RootState, callSid: string) =>
  selectCalls(state).find(call => call.callSid === callSid && call.backend === 'arqos');

const notify = (key: string) => showToast({ message: i18n.t(key) });

type CallRequest = 'accept' | 'pass' | 'terminate';

// The call is over, or goes on, whatever the server answers: nothing to tell the user.
const requestQuietly = async (request: CallRequest, call: LiveCall) => {
  if (!call.inboxId) return;
  try {
    await ArqosCallService[request](call.inboxId, call.callSid, call.accountId);
    callLogger.debug(`arqos ${request}: done`, call.callSid);
  } catch (error) {
    callLogger.debug(`arqos ${request}: failed (${getHttpStatus(error)})`, call.callSid);
  }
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
      if (!found) return { status: 'already_ended' };
      const call = {
        ...found,
        accountId: found.accountId ?? selectCurrentUserAccountId(getState()) ?? undefined,
      };
      const log = (step: string) => callLogger.debug(`arqos join: ${step}`, callSid);

      let media: number | undefined;
      const releaseMedia = async () => {
        if (media !== undefined) await callEngine.hangup('whatsapp', media).catch(() => {});
      };
      // Withdrawn, ended or given up by the user while the answer was on its way.
      const isAbandoned = () => isJoinCancelled(callSid) || !findArqosCall(getState(), callSid);
      const drop = async (noticeKey?: string) => {
        dispatch(dismissCall(callSid));
        dispatch(clearLocalCall(callSid));
        if (noticeKey) notify(noticeKey);
        await releaseMedia();
      };

      log('started');
      // From here the ring deadline no longer removes the call.
      dispatch(setIsJoining(callSid));
      try {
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
            confirmWhenReady();
          });
          const sdpAnswer = await answering;
          if (!isAbandoned()) {
            log('answer created');
            try {
              await ArqosCallService.preAccept(inboxId, callSid, sdpAnswer, call.accountId);
              claimed = true;
            } catch (error) {
              if (isAbandoned()) throw error;
              const kind = isCanceledError(error) ? 'session' : classifyArqosCallError(error);
              log(`claim refused: ${kind} (${getHttpStatus(error)})`);
              // Never claimed, so there is nothing to end on the server.
              await drop(
                {
                  gone: 'CONVERSATION.CALLS.ARQOS.GONE',
                  forbidden: 'ERRORS.NOT_ALLOWED',
                  failed: 'CONVERSATION.CALLS.ARQOS.CONNECT_FAILED',
                  session: undefined,
                }[kind],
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
            // Past the deadline the call may already ring for another agent.
            const ownsTurn = !call.ringExpiresAt || call.ringExpiresAt > Date.now();
            await drop('CONVERSATION.CALLS.ARQOS.CONNECT_FAILED');
            if (ownsTurn) await requestQuietly('terminate', call);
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
          await drop('CONVERSATION.CALLS.ARQOS.CONNECT_FAILED');
          await requestQuietly('terminate', call);
          return { status: 'already_ended' };
        }

        log('claimed');
        dispatch(setCallActive(callSid));
        confirmWhenReady();
        await keepAudioChoices(getState);
        return { status: 'joined' };
      } finally {
        dispatch(setIsJoining(false));
      }
    },
  ),

  /** Hands the turn to the next agent. It is over for this user even if the request fails. */
  pass: createAsyncThunk<void, string, { state: RootState }>(
    'calls/arqosPass',
    async (callSid, { getState, dispatch }) => {
      const call = findArqosCall(getState(), callSid);
      if (!call) return;
      if (selectLocalCallSid(getState()) === callSid) {
        await callEngine.hangup('whatsapp').catch(() => {});
        dispatch(clearLocalCall(callSid));
      }
      dispatch(dismissCall(callSid));
      await requestQuietly('pass', call);
    },
  ),

  /** Ends the active call; with a `callSid`, only when that is the active one. */
  end: createAsyncThunk<void, string | undefined, { state: RootState }>(
    'calls/arqosEnd',
    async (callSid, { getState, dispatch }) => {
      const call = selectActiveCall(getState());
      if (call?.backend !== 'arqos' || (callSid && call.callSid !== callSid)) return;
      const ending = requestQuietly('terminate', call);
      dispatch(markCallDismissed(call.callSid));
      dispatch(clearActiveCall());
      dispatch(clearLocalCall(call.callSid));
      await callEngine.hangup('whatsapp').catch(() => {});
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
