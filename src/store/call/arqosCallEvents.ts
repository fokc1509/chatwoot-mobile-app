import { arqosIncomingToCall } from '@/services/voice/arqos/arqosCallMapping';
import type {
  ArqosIncomingEvent,
  ArqosPendingCall,
  ArqosTerminatedEvent,
  ArqosWithdrawnEvent,
} from '@/services/voice/arqos/arqosCallTypes';
import type { RootState } from '@/store';

import { selectHasConverter } from './arqosConverterSlice';
import { selectCalls, selectDismissedCallSids } from './callSelectors';
import type { LiveCall, LiveCallInput } from './callTypes';

type Ignore = { action: 'ignore' };
export type ArqosIncomingDecision =
  | { action: 'add'; call: LiveCallInput }
  | { action: 'refresh'; callSid: string; ringExpiresAt: number }
  // Whether the app can take the call is still to be asked of the server.
  | { action: 'check-converter' }
  | Ignore;
export type ArqosRemovalDecision = { action: 'remove' | 'end-local'; callSid: string } | Ignore;

const IGNORE: Ignore = { action: 'ignore' };

/** From the tap on Answer: the join is running, or the call already owns the audio. */
export const isBeingAnswered = (state: RootState, callSid: string) =>
  state.calls.joiningCallSid === callSid || state.calls.localCallSid === callSid;

/** The call can be answered: it has Meta's offer, or the app makes the offer. */
export const isAnswerable = (call: LiveCall | undefined): boolean =>
  !!call?.sdpOffer || call?.media === 'wzz';

/** Reported by the phone's push; what it takes to answer it is still to come from the server. */
export const isArqosPlaceholder = (call: LiveCall | undefined) =>
  call?.backend === 'arqos' &&
  call.callDirection === 'inbound' &&
  !isAnswerable(call) &&
  !call.isActive;

const isTaken = (state: RootState, call: LiveCall) =>
  call.isActive || isBeingAnswered(state, call.callSid);

const findArqosCall = (state: RootState, callSid: string) =>
  selectCalls(state).find(call => call.callSid === callSid && call.backend === 'arqos');

/** What the realtime events of the Arqos server do to the calls in the store. */
export const arqosCallEvents = {
  onIncoming(
    state: RootState,
    event: ArqosIncomingEvent | ArqosPendingCall,
    now: number,
  ): ArqosIncomingDecision {
    const call = arqosIncomingToCall(event, now);
    if (!call || selectDismissedCallSids(state).includes(call.callSid)) return IGNORE;
    const existing = selectCalls(state).find(entry => entry.callSid === call.callSid);
    const isWaiting = isArqosPlaceholder(existing);
    if (existing && !isWaiting && isTaken(state, existing)) return IGNORE;
    if (call.media === 'wzz') {
      const hasConverter = selectHasConverter(state, call.inboxId, call.accountId, call.line);
      if (hasConverter === undefined) return { action: 'check-converter' };
      if (!hasConverter) return IGNORE;
    }
    // Even while being answered: the answer waits for the offer.
    if (isWaiting) return { action: 'add', call };
    // iOS may give back a ringing call without its offer; adding it again completes it.
    if (existing?.backend !== 'arqos') return { action: 'add', call };
    return { action: 'refresh', callSid: call.callSid, ringExpiresAt: call.ringExpiresAt ?? now };
  },

  // While the user is answering, the server's reply to the claim decides, not this event.
  onWithdrawn(state: RootState, event: ArqosWithdrawnEvent): ArqosRemovalDecision {
    const call = findArqosCall(state, event.call_id);
    if (!call || isTaken(state, call)) return IGNORE;
    return { action: 'remove', callSid: call.callSid };
  },

  onTerminated(state: RootState, event: ArqosTerminatedEvent): ArqosRemovalDecision {
    const call = findArqosCall(state, event.call_id);
    if (!call) return IGNORE;
    return { action: isTaken(state, call) ? 'end-local' : 'remove', callSid: call.callSid };
  },
};
