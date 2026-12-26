import { combineReducers, configureStore } from '@reduxjs/toolkit';

import type { RootState } from '@/store';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosPendingCall } from '@/services/voice/arqos/arqosCallTypes';
import { systemCall } from '@/services/voice/systemCall';

import callReducer, {
  addCall,
  dismissCall,
  markLocalCall,
  removeCall,
  setCallActive,
  setIsJoining,
} from '../callSlice';
import type { LiveCallInput } from '../callTypes';
import { arqosCallSync, reconcileArqosPending } from '../arqosCallSync';

jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: { pending: jest.fn() },
}));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/services/voice/systemCall', () => ({
  systemCall: { endedBySid: jest.fn() },
  systemEndReason: jest.fn(),
}));

const NOW = 1_000_000;
const SID = 'wacid.1';
const fetchPending = ArqosCallService.pending as jest.Mock;

const pendingCall = (overrides: Partial<ArqosPendingCall> = {}): ArqosPendingCall => ({
  call_id: SID,
  sdp: 'v=0 offer',
  from: '+5511999990000',
  conversation_id: 42,
  inbox_id: 7,
  account_id: 1,
  contact_name: 'Ana',
  provider: 'meta',
  direction: 'inbound',
  ring_seconds: 12,
  ...overrides,
});
const ringing = (overrides: Partial<LiveCallInput> = {}): LiveCallInput => ({
  callSid: SID,
  backend: 'arqos',
  provider: 'whatsapp',
  callDirection: 'inbound',
  inboxId: 7,
  accountId: 1,
  addedAt: NOW - 5_000,
  ringExpiresAt: NOW + 10_000,
  ...overrides,
});

const META_INBOX = { id: 7, callingEnabled: true, whatsappCallingConfig: { provider: 'meta' } };
const WZZ_INBOX = { id: 8, callingEnabled: true, whatsappCallingConfig: { provider: 'wzz' } };

type User = { id: number; account_id: number } | null;
const build = (inboxes: { id: number }[] = [META_INBOX]) =>
  configureStore({
    reducer: combineReducers({
      calls: callReducer,
      auth: (
        state: { user: User } = { user: { id: 1, account_id: 1 } },
        action: { type: string; user?: User },
      ) => (action.type === 'test/user' ? { user: action.user ?? null } : state),
      inboxes: () => ({
        ids: inboxes.map(inbox => inbox.id),
        entities: Object.fromEntries(inboxes.map(inbox => [inbox.id, inbox])),
      }),
    }),
  });
type TestStore = ReturnType<typeof build>;
const sync = (store: TestStore) =>
  arqosCallSync.syncPending(store as unknown as Parameters<typeof arqosCallSync.syncPending>[0]);
const sids = (store: TestStore) => store.getState().calls.calls.map(call => call.callSid);
const holdRequest = () => {
  let settle!: { resolve: (calls: ArqosPendingCall[]) => void; reject: (error: Error) => void };
  fetchPending.mockImplementationOnce(
    () => new Promise((resolve, reject) => (settle = { resolve, reject })),
  );
  return () => settle;
};

let now: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  fetchPending.mockReset().mockResolvedValue([]);
  now = jest.spyOn(Date, 'now').mockReturnValue(NOW);
});
afterEach(() => now.mockRestore());

describe('reconcileArqosPending', () => {
  const stateAfter = (...actions: Parameters<typeof callReducer>[1][]) =>
    ({
      calls: actions.reduce(callReducer, callReducer(undefined, { type: 'INIT' })),
      auth: { user: { id: 1, account_id: 1 } },
    }) as unknown as RootState;

  it('adds a pending call that is not in the store', () => {
    const call = pendingCall();
    expect(reconcileArqosPending(stateAfter(), [call], NOW)).toEqual({ add: [call], remove: [] });
  });

  it('keeps a call that rings on both sides, without adding it again', () => {
    expect(reconcileArqosPending(stateAfter(addCall(ringing())), [pendingCall()], NOW)).toEqual({
      add: [],
      remove: [],
    });
  });

  it('completes a ringing call that iOS gave back without its offer', () => {
    const state = stateAfter(addCall(ringing({ backend: undefined })));
    expect(reconcileArqosPending(state, [pendingCall()], NOW).add).toHaveLength(1);
  });

  it.each([
    ['of a wzz inbox', { provider: 'wzz' }],
    ['without an offer', { sdp: null }],
    ['with no time left', { ring_seconds: 0 }],
    ['made by the company', { direction: 'outbound' }],
  ])('does not add a call %s', (_, overrides) => {
    expect(reconcileArqosPending(stateAfter(), [pendingCall(overrides)], NOW).add).toEqual([]);
  });

  it('does not add a call that was dismissed here', () => {
    const state = stateAfter(addCall(ringing()), dismissCall(SID));
    expect(reconcileArqosPending(state, [pendingCall()], NOW)).toEqual({ add: [], remove: [] });
  });

  it('removes a ringing call that the server no longer lists', () => {
    expect(reconcileArqosPending(stateAfter(addCall(ringing())), [], NOW)).toEqual({
      add: [],
      remove: [SID],
    });
  });

  it('keeps a listed call even with no time left; its own deadline removes it', () => {
    const state = stateAfter(addCall(ringing()));
    expect(reconcileArqosPending(state, [pendingCall({ ring_seconds: 0 })], NOW).remove).toEqual(
      [],
    );
  });

  it('keeps a call younger than 2 seconds', () => {
    const at = (addedAt: number) =>
      reconcileArqosPending(stateAfter(addCall(ringing({ addedAt }))), [], NOW).remove;
    expect(at(NOW - 1_999)).toEqual([]);
    expect(at(NOW - 2_000)).toEqual([SID]);
  });

  it.each([
    ['tapped', [setIsJoining(SID)]],
    ['joining', [setIsJoining(SID), markLocalCall(SID)]],
    ['active', [markLocalCall(SID), setCallActive(SID, NOW)]],
  ])('keeps a call that is %s', (_, actions) => {
    const state = stateAfter(addCall(ringing()), ...actions);
    expect(reconcileArqosPending(state, [], NOW).remove).toEqual([]);
  });

  it('leaves alone the calls of upstream and of another account', () => {
    const state = stateAfter(
      addCall(ringing({ callSid: 'upstream', backend: undefined })),
      addCall(ringing({ callSid: 'other-account', accountId: 2 })),
    );
    expect(reconcileArqosPending(state, [], NOW).remove).toEqual([]);
  });
});

describe('arqosCallSync.syncPending', () => {
  it.each([
    ['no inbox', []],
    ['no inbox that calls through Meta', [{ id: 1 }, WZZ_INBOX]],
  ])('makes no request with %s', async (_, inboxes) => {
    await sync(build(inboxes));
    expect(fetchPending).not.toHaveBeenCalled();
  });

  it('makes no request when signed out', async () => {
    const store = build();
    store.dispatch({ type: 'test/user', user: null });
    await sync(store);
    expect(fetchPending).not.toHaveBeenCalled();
  });

  it('rings a pending call with the time that is left', async () => {
    const store = build();
    fetchPending.mockResolvedValueOnce([pendingCall()]);
    await sync(store);
    expect(store.getState().calls.calls).toEqual([
      expect.objectContaining({ callSid: SID, backend: 'arqos', ringExpiresAt: NOW + 12_000 }),
    ]);
  });

  it('ends a call that is gone, without dismissing it', async () => {
    const store = build();
    store.dispatch(addCall(ringing()));
    await sync(store);
    expect(sids(store)).toEqual([]);
    expect(store.getState().calls.dismissedCallSids).toEqual([]);
    expect(systemCall.endedBySid).toHaveBeenCalledWith(expect.anything(), SID, 'unanswered');
  });

  it('removes nothing when the request fails or answers something else', async () => {
    const store = build();
    store.dispatch(addCall(ringing()));
    fetchPending.mockRejectedValueOnce(new Error('Network Error'));
    await expect(sync(store)).resolves.toBeUndefined();
    fetchPending.mockResolvedValueOnce(undefined);
    await expect(sync(store)).resolves.toBeUndefined();
    expect(sids(store)).toEqual([SID]);
  });

  it('makes one request at a time and recovers after a failure', async () => {
    const store = build();
    const request = holdRequest();
    const first = sync(store);
    await sync(store);
    expect(fetchPending).toHaveBeenCalledTimes(1);
    request().reject(new Error('Network Error'));
    await first;
    await sync(store);
    expect(fetchPending).toHaveBeenCalledTimes(2);
  });

  it('keeps a call that the socket delivered during a slow request', async () => {
    const store = build();
    const request = holdRequest();
    const syncing = sync(store);
    store.dispatch(addCall(ringing({ addedAt: NOW + 100 })));
    now.mockReturnValue(NOW + 6_000);
    request().resolve([]);
    await syncing;
    expect(sids(store)).toEqual([SID]);
  });

  it('does not ring again a call that was withdrawn during the request', async () => {
    const store = build();
    store.dispatch(addCall(ringing()));
    const request = holdRequest();
    const syncing = sync(store);
    store.dispatch(removeCall(SID));
    request().resolve([pendingCall()]);
    await syncing;
    expect(sids(store)).toEqual([]);
  });

  it('discards the answer for an account that is no longer selected', async () => {
    const store = build();
    const request = holdRequest();
    const stale = sync(store);
    store.dispatch({ type: 'test/user', user: { id: 1, account_id: 2 } });
    fetchPending.mockResolvedValueOnce([pendingCall({ call_id: 'new', account_id: 2 })]);
    await sync(store);
    expect(sids(store)).toEqual(['new']);
    request().resolve([pendingCall()]);
    await stale;
    expect(sids(store)).toEqual(['new']);
  });
});
