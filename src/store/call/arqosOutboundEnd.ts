import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosCallState } from '@/services/voice/arqos/arqosCallTypes';
import { callLogger } from '@/services/voice/callLogger';
import type { RootState } from '@/store';
import { selectUserId } from '@/store/auth/authSelectors';
import { getHttpStatus } from '@/utils/httpUtils';

import type { LiveCall } from './callTypes';

/** A call the user made; without `callSid` when its id never reached the app. */
type Target = Partial<
  Pick<LiveCall, 'callSid' | 'inboxId' | 'accountId' | 'conversationDisplayId'>
>;
type GetState = () => RootState;

// After the failure. The server may place a call long after the app stopped waiting for it.
const LOOKUPS_AT_MS = [0, 5_000, 15_000, 45_000];

const keyOf = ({ accountId, conversationDisplayId }: Target) =>
  `${accountId}:${conversationDisplayId}`;

// All by conversation: the server only keeps the latest call of each, so a new one must not start
// before the earlier one is over.
const requests = new Map<string, Promise<unknown>>();
const lookups = new Map<string, { stop: () => void }>();

const placedHere = new Map<string, Target>();

const trackRequest = (target: Target, request: Promise<unknown>) => {
  const key = keyOf(target);
  const settled = request
    .catch(() => {})
    .then(() => {
      if (requests.get(key) === settled) requests.delete(key);
    });
  requests.set(key, settled);
};

/** The server still has this call open. */
export const isOutboundOpen = (state: ArqosCallState) =>
  state.call_direction === 'outbound' &&
  (state.call_status === 'ringing' || state.call_status === 'in-progress');

/** False when the contact's phone may still ring: no response, a timeout, a rate limit or a server failure. */
const sendTerminate = async ({ callSid, inboxId, accountId }: Target): Promise<boolean> => {
  if (!callSid || !inboxId) return false;
  try {
    await ArqosCallService.terminate(inboxId, callSid, accountId);
    callLogger.debug('arqos terminate: done', callSid);
    return true;
  } catch (error) {
    const status = getHttpStatus(error);
    callLogger.debug(`arqos terminate: failed (${status})`, callSid);
    return status !== undefined && status < 500 && status !== 408 && status !== 429;
  }
};

/**
 * Ends the call that the conversation shows as open and of this user. Only for a `connect` or a
 * `terminate` sent from here whose outcome is unknown: it cannot tell a call of the web panel
 * apart when the id is unknown.
 */
const endWhenFound = async (target: Target, getState: GetState) => {
  const { accountId, conversationDisplayId } = target;
  const userId = selectUserId(getState());
  if (!conversationDisplayId || !userId) return;
  const key = keyOf(target);
  let isStopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const lookup = {
    stop: () => {
      isStopped = true;
      clearTimeout(timer);
    },
  };
  lookups.get(key)?.stop();
  lookups.set(key, lookup);

  const startedAt = Date.now();
  for (const offset of LOOKUPS_AT_MS) {
    /* eslint-disable no-await-in-loop */
    const delay = startedAt + offset - Date.now();
    if (delay > 0) {
      await new Promise(resolve => {
        timer = setTimeout(resolve, delay);
      });
    }
    if (isStopped || selectUserId(getState()) !== userId) break;
    try {
      const state = await ArqosCallService.callState(conversationDisplayId, accountId);
      if (isStopped) break;
      const callSid = state.call_sid ?? undefined;
      const isSameCall = !!callSid && callSid === target.callSid;
      const isMine = Number(state.call_agent_id) === userId && (isSameCall || !target.callSid);
      const isFound = !!callSid && isMine && isOutboundOpen(state);
      callLogger.debug(`arqos outbound lookup: ${isFound ? 'open' : 'none'}`, callSid ?? '-');
      if (isFound) {
        const inboxId = target.inboxId ?? state.inbox_id;
        if (await sendTerminate({ accountId, inboxId, callSid })) break;
      } else if (isSameCall && !isOutboundOpen(state)) break;
    } catch (error) {
      callLogger.debug(`arqos outbound lookup: failed (${getHttpStatus(error)})`, '-');
    }
    /* eslint-enable no-await-in-loop */
  }
  if (lookups.get(key) === lookup) lookups.delete(key);
};

/** What is still open about the calls this device placed, until each is over on the server. */
export const outboundEnd = {
  /** Resolves with the request; if that leaves the outcome open, it goes on in the background. */
  terminate(call: Target, getState: GetState): Promise<void> {
    // What the system reports about a call may be incomplete or outdated.
    const target = { ...call, ...(call.callSid ? placedHere.get(call.callSid) : undefined) };
    const userId = selectUserId(getState());
    const request = sendTerminate(target).then(isSettled => {
      if (!isSettled && selectUserId(getState()) === userId) endWhenFound(target, getState);
    });
    trackRequest(target, request);
    return request;
  },

  /** For a `connect` that failed without telling whether the server placed the call. */
  lookUp(target: Omit<Target, 'callSid'>, getState: GetState) {
    endWhenFound(target, getState);
  },

  trackRequest,

  /** An earlier call to the same contact may still ring. */
  isLookingUp: (target: Target) => lookups.has(keyOf(target)),

  /** Waits for the open requests about earlier calls to the same contact. */
  async requestsSettled(target: Target) {
    const key = keyOf(target);
    // One may start another.
    // eslint-disable-next-line no-await-in-loop
    while (requests.has(key)) await requests.get(key);
  },

  /** The system may ask about a call after it left the store, without saying who made it. */
  remember(callSid: string, target: Target) {
    placedHere.set(callSid, target);
  },
  isPlacedHere: (callSid: string) => placedHere.has(callSid),

  /** On logout. */
  reset() {
    lookups.forEach(lookup => lookup.stop());
    lookups.clear();
    requests.clear();
    placedHere.clear();
  },
};
