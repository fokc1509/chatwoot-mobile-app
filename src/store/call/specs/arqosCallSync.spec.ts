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
import { arqosCallHandlers } from '../arqosCallHandlers';
import { arqosCallSync, reconcileArqosPending } from '../arqosCallSync';
import converterReducer, { converterKnown } from '../arqosConverterSlice';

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
  sdpOffer: 'v=0 offer',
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
      arqosConverters: converterReducer,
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
const sync = (store: TestStore, options?: { isPoll: boolean }) =>
  arqosCallSync.syncPending(
    store as unknown as Parameters<typeof arqosCallSync.syncPending>[0],
    options,
  );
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
    ['without an offer', { sdp: null }],
    ['with no time left', { ring_seconds: 0 }],
    ['made by the company', { direction: 'outbound' }],
  ])('does not add a call %s', (_, overrides) => {
    expect(reconcileArqosPending(stateAfter(), [pendingCall(overrides)], NOW).add).toEqual([]);
  });

  it('lets a wzz call through unless its inbox is known to have no converter', () => {
    const call = pendingCall({ provider: 'wzz', sdp: null });
    const added = (arqosConverters?: Record<string, boolean>) =>
      reconcileArqosPending({ ...stateAfter(), arqosConverters } as RootState, [call], NOW).add;
    expect(added()).toEqual([call]);
    expect(added({ '1:7': true })).toEqual([call]);
    expect(added({ '1:7': false })).toEqual([]);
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
    ['no calling inbox', [{ id: 1 }, { ...META_INBOX, callingEnabled: false }]],
    ['only a wzz inbox not asked about yet', [{ id: 1 }, WZZ_INBOX]],
  ])('makes no request with %s', async (_, inboxes) => {
    await sync(build(inboxes));
    expect(fetchPending).not.toHaveBeenCalled();
  });

  it.each([
    [true, 1],
    [false, 0],
  ])('with only a wzz inbox whose converter is %s, makes %d requests', async (enabled, count) => {
    const store = build([WZZ_INBOX]);
    store.dispatch(converterKnown({ accountId: 1, inboxId: 8, enabled }));
    await sync(store);
    expect(fetchPending).toHaveBeenCalledTimes(count);
  });

  it('rings a pending wzz call and ignores the one the user makes', async () => {
    const store = build([WZZ_INBOX]);
    store.dispatch(converterKnown({ accountId: 1, inboxId: 8, enabled: true }));
    const wzz = { provider: 'wzz', sdp: null, inbox_id: 8 };
    fetchPending.mockResolvedValueOnce([
      pendingCall(wzz),
      pendingCall({ ...wzz, call_id: 'out', direction: 'outbound', ring_seconds: 0 }),
    ]);
    await sync(store);
    expect(store.getState().calls.calls).toEqual([
      expect.objectContaining({ callSid: SID, media: 'wzz', ringExpiresAt: NOW + 12_000 }),
    ]);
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

  it.each([
    ['answers', (request: ReturnType<ReturnType<typeof holdRequest>>) => request.resolve([])],
    [
      'fails',
      (request: ReturnType<ReturnType<typeof holdRequest>>) =>
        request.reject(new Error('Network Error')),
    ],
  ])('syncs exactly once more when asked during a request that %s', async (_, settle) => {
    const store = build();
    const request = holdRequest();
    const first = sync(store);
    await sync(store);
    await sync(store);
    expect(fetchPending).toHaveBeenCalledTimes(1);
    fetchPending.mockResolvedValueOnce([pendingCall()]);
    settle(request());
    await first;
    expect(fetchPending).toHaveBeenCalledTimes(2);
    expect(sids(store)).toEqual([SID]);
  });

  it('does not repeat for a poll tick during a request', async () => {
    const store = build();
    const request = holdRequest();
    const first = sync(store);
    await sync(store, { isPoll: true });
    request().resolve([]);
    await first;
    expect(fetchPending).toHaveBeenCalledTimes(1);
  });

  it('counts the deadline from the request, not from the answer', async () => {
    const store = build();
    const request = holdRequest();
    const syncing = sync(store);
    now.mockReturnValue(NOW + 4_000);
    request().resolve([
      pendingCall({ ring_seconds: 12 }),
      pendingCall({ call_id: 'over', ring_seconds: 4 }),
    ]);
    await syncing;
    expect(store.getState().calls.calls).toEqual([
      expect.objectContaining({ callSid: SID, ringExpiresAt: NOW + 12_000 }),
    ]);
  });

  it('does not ring a call that the server withdrew but still lists', async () => {
    const store = build();
    store.dispatch(addCall(ringing()));
    arqosCallHandlers.withdrawn(
      store as unknown as Parameters<typeof arqosCallHandlers.withdrawn>[0],
      {
        call_id: SID,
        conversation_id: 42,
        account_id: 1,
      },
    );
    expect(sids(store)).toEqual([]);
    fetchPending.mockResolvedValueOnce([pendingCall()]);
    await sync(store);
    expect(sids(store)).toEqual([]);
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
