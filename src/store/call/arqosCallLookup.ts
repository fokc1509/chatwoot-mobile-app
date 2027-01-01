import type { UnknownAction } from '@reduxjs/toolkit';

import { arqosIncomingToCall } from '@/services/voice/arqos/arqosCallMapping';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosPendingCall } from '@/services/voice/arqos/arqosCallTypes';
import { callLogger } from '@/services/voice/callLogger';
import { endSystemCall } from '@/services/voice/chatwootCalls';
import type { RootState } from '@/store';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import { getHttpStatus, isCanceledError } from '@/utils/httpUtils';
import { isExpiredSession } from '@/utils/unauthorized';

import {
  arqosCallEvents,
  isAnswerable,
  isArqosPlaceholder,
  isBeingAnswered,
} from './arqosCallEvents';
import { isInSelectedAccount } from './arqosCallSelectors';
import { ensureConverter } from './arqosConverter';
import { selectCalls } from './callSelectors';
import { addCall, dismissCall } from './callSlice';
import type { LiveCall } from './callTypes';

type Api = { dispatch: (action: UnknownAction) => unknown; getState: () => RootState };

/** `ready`: the call can be answered. `gone`: it does not ring for this user any more. */
export type ArqosLookupResult = 'ready' | 'gone';

const RETRY_DELAY_MS = 1_000;

type Listing = { item: ArqosPendingCall | undefined; requestedAt: number };
const listings = new Map<string, Promise<Listing>>();

const requestListing = async (callSid: string, accountId?: number): Promise<Listing> => {
  const request = async () => {
    const requestedAt = Date.now();
    const pending = await ArqosCallService.pending(accountId);
    return { item: pending.find(entry => entry.call_id === callSid), requestedAt };
  };
  try {
    return await request();
  } catch (error) {
    callLogger.debug(`arqos lookup: failed (${getHttpStatus(error)})`, callSid);
    if (isCanceledError(error) || isExpiredSession(error)) throw error;
    await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
    return request();
  }
};

/** The pending list's entry for a call; one request at a time, tried twice. */
const fetchListing = (callSid: string, accountId?: number) => {
  const running = listings.get(callSid);
  if (running) return running;
  const listing = requestListing(callSid, accountId).finally(() => listings.delete(callSid));
  listings.set(callSid, listing);
  return listing;
};

const findCall = (state: RootState, callSid: string): LiveCall | undefined =>
  selectCalls(state).find(call => call.callSid === callSid && call.backend === 'arqos');

const resultNow = (api: Api, callSid: string): ArqosLookupResult =>
  isAnswerable(findCall(api.getState(), callSid)) ? 'ready' : 'gone';

const lookUp = async (api: Api, callSid: string): Promise<ArqosLookupResult> => {
  const { getState, dispatch } = api;
  const isWaiting = () => isArqosPlaceholder(findCall(getState(), callSid));
  const call = findCall(getState(), callSid);
  // Only the selected account's calls can be answered.
  if (call && isWaiting() && isInSelectedAccount(getState(), call)) {
    const accountId = call.accountId ?? selectCurrentUserAccountId(getState()) ?? undefined;
    let listing: Listing;
    try {
      listing = await fetchListing(callSid, accountId);
    } catch (error) {
      if (isWaiting()) throw error;
      return resultNow(api, callSid);
    }
    const { item, requestedAt } = listing;
    const listed = item && isWaiting() ? arqosIncomingToCall(item, requestedAt) : null;
    if (listed?.media === 'wzz' && listed.inboxId) {
      await ensureConverter(api, { inboxId: listed.inboxId, accountId, line: listed.line });
    }
    const isTurnOver = listed?.media === 'wzz' && (listed.ringExpiresAt ?? 0) <= Date.now();
    // Ended here or completed by the socket meanwhile: the list is older than that.
    if (isWaiting() && item && !isTurnOver) {
      const decision = arqosCallEvents.onIncoming(getState(), item, requestedAt);
      // Still unknown, because the request failed: the call rings on, as when the list fails.
      if (decision.action === 'check-converter') throw new Error('The converter is unknown');
      if (decision.action === 'add') dispatch(addCall(decision.call));
    }
  }
  const waiting = findCall(getState(), callSid);
  if (waiting && isArqosPlaceholder(waiting)) {
    // Before the removal, so that the system does not show it as ended by the contact.
    const reason = isBeingAnswered(getState(), callSid) ? 'answered_elsewhere' : 'unanswered';
    if (waiting.systemUuid) endSystemCall(waiting.systemUuid, reason);
    dispatch(dismissCall(callSid));
  }
  const result = resultNow(api, callSid);
  callLogger.debug(`arqos lookup: ${result}`, callSid);
  return result;
};

type Lookup = { promise: Promise<ArqosLookupResult>; settle: () => void };
const lookups = new Map<string, Lookup>();

/**
 * Completes, from the pending list, calls that the phone reported by push: the push has no offer
 * and no exact deadline.
 */
export const arqosCallLookup = {
  isRunning: (callSid: string) => lookups.has(callSid),

  /** Shared by whoever waits for the same call. Rejects when the server could not be asked. */
  complete(api: Api, callSid: string): Promise<ArqosLookupResult> {
    const running = lookups.get(callSid);
    if (running) return running.promise;
    if (resultNow(api, callSid) === 'ready') return Promise.resolve('ready');
    let settle!: () => void;
    const settled = new Promise<ArqosLookupResult>(resolve => {
      settle = () => resolve(resultNow(api, callSid));
    });
    const lookup: Lookup = { promise: settled, settle };
    lookups.set(callSid, lookup);
    lookup.promise = Promise.race([settled, lookUp(api, callSid)]).finally(() => {
      if (lookups.get(callSid) === lookup) lookups.delete(callSid);
    });
    return lookup.promise;
  },

  /** The call got its offer or ended by other means: whoever waits need not wait longer. */
  settle: (callSid: string) => lookups.get(callSid)?.settle(),

  /** The inbox of a call whose push did not name it. */
  async findInboxId(callSid: string, accountId?: number): Promise<number | undefined> {
    const listing = await fetchListing(callSid, accountId).catch(() => undefined);
    return listing?.item?.inbox_id;
  },
};
