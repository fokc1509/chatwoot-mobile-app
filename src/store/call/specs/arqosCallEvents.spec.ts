import type {
  ArqosIncomingEvent,
  ArqosPendingCall,
  ArqosTerminatedEvent,
  ArqosWithdrawnEvent,
} from '@/services/voice/arqos/arqosCallTypes';
import type { RootState } from '@/store';
import { VOICE_CALL_PROVIDERS } from '@/constants';

import callReducer, {
  addCall,
  dismissCall,
  markLocalCall,
  setCallActive,
  setIsJoining,
} from '../callSlice';
import type { LiveCallInput } from '../callTypes';
import { arqosCallEvents } from '../arqosCallEvents';

const NOW = 1_000_000;

const incoming = (overrides: Partial<ArqosPendingCall> = {}): ArqosIncomingEvent => ({
  call_id: 'wacid.1',
  sdp: 'v=0 offer',
  from: '+5511999990000',
  conversation_id: 42,
  inbox_id: 7,
  account_id: 1,
  contact_name: 'Ana',
  provider: 'meta',
  ring_seconds: 15,
  ...overrides,
});
const withdrawn: ArqosWithdrawnEvent = {
  call_id: 'wacid.1',
  conversation_id: 42,
  account_id: 1,
};
const terminated: ArqosTerminatedEvent = { ...withdrawn, status: 'completed' };

const ringing: LiveCallInput = {
  callSid: 'wacid.1',
  backend: 'arqos',
  provider: VOICE_CALL_PROVIDERS.WHATSAPP,
  callDirection: 'inbound',
  inboxId: 7,
  accountId: 1,
  sdpOffer: 'v=0 offer',
  ringExpiresAt: NOW + 5_000,
};

const stateAfter = (...actions: Parameters<typeof callReducer>[1][]) =>
  ({
    calls: actions.reduce(callReducer, callReducer(undefined, { type: 'INIT' })),
  }) as unknown as RootState;

const ringingState = () => stateAfter(addCall(ringing));
// The tap: joining is set first, the call only owns the media once the previous one is released.
const tappedState = () => stateAfter(addCall(ringing), setIsJoining('wacid.1'));
const joiningState = () =>
  stateAfter(addCall(ringing), setIsJoining('wacid.1'), markLocalCall('wacid.1'));
const activeState = () =>
  stateAfter(addCall(ringing), markLocalCall('wacid.1'), setCallActive('wacid.1', NOW));

describe('arqosCallEvents.onIncoming', () => {
  it('adds a call that is not in the store', () => {
    const decision = arqosCallEvents.onIncoming(stateAfter(), incoming(), NOW);
    expect(decision).toEqual({
      action: 'add',
      call: expect.objectContaining({
        callSid: 'wacid.1',
        backend: 'arqos',
        ringExpiresAt: NOW + 15_000,
      }),
    });
  });

  it('only moves the deadline of a call that already rings', () => {
    expect(arqosCallEvents.onIncoming(ringingState(), incoming(), NOW)).toEqual({
      action: 'refresh',
      callSid: 'wacid.1',
      ringExpiresAt: NOW + 15_000,
    });
  });

  it.each([
    ['tapped', tappedState],
    ['joining', joiningState],
    ['active', activeState],
  ])('ignores a repeated event for a call that is %s', (_, state) => {
    expect(arqosCallEvents.onIncoming(state(), incoming(), NOW)).toEqual({ action: 'ignore' });
  });

  it('ignores a call that was dismissed here', () => {
    const state = stateAfter(addCall(ringing), dismissCall('wacid.1'));
    expect(arqosCallEvents.onIncoming(state, incoming(), NOW)).toEqual({ action: 'ignore' });
  });

  it('completes a ringing call that iOS gave back without its Arqos data', () => {
    const state = stateAfter(
      addCall({ callSid: 'wacid.1', provider: 'whatsapp', callDirection: 'inbound' }),
    );
    expect(arqosCallEvents.onIncoming(state, incoming(), NOW).action).toBe('add');
  });

  it.each([
    ['of a wzz inbox', { provider: 'wzz' }],
    ['without an offer', { sdp: null }],
    ['with no time left', { ring_seconds: 0 }],
    ['with a negative time', { ring_seconds: -3 }],
    ['without a time', { ring_seconds: undefined }],
  ])('never rings an event %s', (_, overrides) => {
    expect(arqosCallEvents.onIncoming(stateAfter(), incoming(overrides), NOW)).toEqual({
      action: 'ignore',
    });
    expect(arqosCallEvents.onIncoming(ringingState(), incoming(overrides), NOW)).toEqual({
      action: 'ignore',
    });
  });
});

describe('arqosCallEvents.onWithdrawn', () => {
  it('removes a ringing call', () => {
    expect(arqosCallEvents.onWithdrawn(ringingState(), withdrawn)).toEqual({
      action: 'remove',
      callSid: 'wacid.1',
    });
  });

  it.each([
    ['tapped', tappedState],
    ['joining', joiningState],
    ['active', activeState],
    ['unknown', () => stateAfter()],
  ])('ignores a call that is %s', (_, state) => {
    expect(arqosCallEvents.onWithdrawn(state(), withdrawn)).toEqual({ action: 'ignore' });
  });
});

describe('arqosCallEvents.onTerminated', () => {
  it('removes a ringing call', () => {
    expect(arqosCallEvents.onTerminated(ringingState(), terminated)).toEqual({
      action: 'remove',
      callSid: 'wacid.1',
    });
  });

  it.each([
    ['tapped', tappedState],
    ['joining', joiningState],
    ['active', activeState],
  ])('ends the local session of a call that is %s', (_, state) => {
    expect(arqosCallEvents.onTerminated(state(), terminated)).toEqual({
      action: 'end-local',
      callSid: 'wacid.1',
    });
  });

  it('ignores an unknown call and a call of the upstream backend', () => {
    const upstream = stateAfter(
      addCall({ callSid: 'wacid.1', provider: 'whatsapp', callDirection: 'inbound' }),
    );
    expect(arqosCallEvents.onTerminated(stateAfter(), terminated)).toEqual({ action: 'ignore' });
    expect(arqosCallEvents.onTerminated(upstream, terminated)).toEqual({ action: 'ignore' });
  });
});
