import { combineReducers, configureStore, type UnknownAction } from '@reduxjs/toolkit';

import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosPendingCall } from '@/services/voice/arqos/arqosCallTypes';

import { arqosCallHandlers } from '../arqosCallHandlers';
import { arqosCallLookup } from '../arqosCallLookup';
import { arqosCallSync } from '../arqosCallSync';
import { ensureConverter, probeConverters } from '../arqosConverter';
import converterReducer, { converterKnown, selectHasConverter } from '../arqosConverterSlice';
import callReducer, {
  addCall,
  dismissCall,
  keepOnlyLocalCall,
  markLocalCall,
  removeCall,
  setIsJoining,
} from '../callSlice';

jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: { pending: jest.fn(), rtcConfig: jest.fn() },
}));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/services/voice/systemCall', () => ({
  systemCall: { endedBySid: jest.fn() },
  systemEndReason: jest.fn(),
}));

const NOW = 1_000_000;
const SID = 'wzz.1';
const ON = { enabled: true, iceServers: [{ urls: 'turn:x', username: 'u', credential: 'secret' }] };
const OFF = { enabled: false };
const rtcConfig = ArqosCallService.rtcConfig as jest.Mock;
const fetchPending = ArqosCallService.pending as jest.Mock;

const META_INBOX = { id: 7, callingEnabled: true, whatsappCallingConfig: { provider: 'meta' } };
const WZZ_INBOX = { id: 8, callingEnabled: true, whatsappCallingConfig: { provider: 'wzz' } };

type User = { id: number; account_id: number } | null;
const build = (inboxes: { id: number }[] = [META_INBOX, WZZ_INBOX]) =>
  configureStore({
    reducer: combineReducers({
      // As the root reducer does.
      calls: (state: ReturnType<typeof callReducer> | undefined, action: UnknownAction) =>
        callReducer(action.type === 'auth/logout' ? undefined : state, action),
      arqosConverters: converterReducer,
      auth: (
        state: { user: User } = { user: { id: 1, account_id: 1 } },
        action: { type: string; user?: User },
      ) => {
        if (action.type === 'auth/logout') return { user: null };
        return action.type === 'test/user' ? { user: action.user ?? null } : state;
      },
      inboxes: () => ({
        ids: inboxes.map(inbox => inbox.id),
        entities: Object.fromEntries(inboxes.map(inbox => [inbox.id, inbox])),
      }),
    }),
  });
type TestStore = ReturnType<typeof build>;
type Store = Parameters<typeof arqosCallHandlers.incoming>[0];
const as = (store: TestStore) => store as unknown as Store;

const event = (overrides: Partial<ArqosPendingCall> = {}): ArqosPendingCall => ({
  call_id: SID,
  sdp: null,
  from: '+5511999990000',
  conversation_id: 42,
  inbox_id: 8,
  account_id: 1,
  contact_name: 'Ana',
  provider: 'wzz',
  ring_seconds: 15,
  ...overrides,
});
const gone = { call_id: SID, conversation_id: 42, account_id: 1 };
const placeholder = {
  callSid: SID,
  backend: 'arqos' as const,
  provider: 'whatsapp' as const,
  callDirection: 'inbound' as const,
  inboxId: 8,
  accountId: 1,
  ringExpiresAt: NOW + 10_000,
};

const calls = (store: TestStore) => store.getState().calls.calls;
const known = (store: TestStore, inboxId = 8) => selectHasConverter(as(store).getState(), inboxId);
const flush = () => new Promise(resolve => setImmediate(resolve));
const holdConfig = () => {
  let settle!: { resolve: (config: unknown) => void; reject: (error: unknown) => void };
  rtcConfig.mockImplementationOnce(
    () => new Promise((resolve, reject) => (settle = { resolve, reject })),
  );
  return () => settle;
};

let store: TestStore;
let now: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  rtcConfig.mockReset().mockResolvedValue(ON);
  fetchPending.mockReset().mockResolvedValue([]);
  now = jest.spyOn(Date, 'now').mockReturnValue(NOW);
  store = build();
});
afterEach(() => now.mockRestore());

describe('ensureConverter', () => {
  it.each([
    [ON, true],
    [OFF, false],
  ])('records the answer of the server: %j', async (config, enabled) => {
    rtcConfig.mockResolvedValueOnce(config);
    await expect(ensureConverter(as(store), { inboxId: 8, accountId: 3 })).resolves.toBe(enabled);
    expect(rtcConfig).toHaveBeenCalledWith(8, 3);
    expect(store.getState().arqosConverters).toEqual({ '3:8': enabled });
  });

  it('asks in the selected account when the call names none', async () => {
    await ensureConverter(as(store), { inboxId: 8 });
    expect(rtcConfig).toHaveBeenCalledWith(8, 1);
  });

  it('is false on a failure, and leaves the inbox unknown', async () => {
    rtcConfig.mockRejectedValueOnce(new Error('Network Error'));
    await expect(ensureConverter(as(store), { inboxId: 8 })).resolves.toBe(false);
    expect(known(store)).toBeUndefined();
  });

  it.each([401, 403, 500, 502])('leaves the inbox unknown on a %d', async status => {
    rtcConfig.mockRejectedValueOnce({ response: { status } });
    await expect(ensureConverter(as(store), { inboxId: 8 })).resolves.toBe(false);
    expect(known(store)).toBeUndefined();
  });

  it('records nothing after a logout', async () => {
    const config = holdConfig();
    const asking = ensureConverter(as(store), { inboxId: 8 });
    store.dispatch({ type: 'auth/logout' });
    config().resolve(ON);
    await expect(asking).resolves.toBe(false);
    expect(known(store)).toBeUndefined();
  });

  it('asks nothing when signed out', async () => {
    store.dispatch({ type: 'auth/logout' });
    await expect(ensureConverter(as(store), { inboxId: 8, accountId: 1 })).resolves.toBe(false);
    expect(rtcConfig).not.toHaveBeenCalled();
  });
});

describe('an account switch', () => {
  const select = (accountId: number) =>
    store.dispatch({ type: 'test/user', user: { id: 1, account_id: accountId } });

  it('leaves what the old account knows, also when the new one is asked about its inboxes', async () => {
    await probeConverters(as(store));
    select(2);
    rtcConfig.mockResolvedValueOnce(OFF);
    await probeConverters(as(store));
    expect(known(store)).toBe(false);
    select(1);
    expect(known(store)).toBe(true);
  });

  it('there and back is not affected by a late answer of the other account', async () => {
    select(2);
    const config = holdConfig();
    const asking = probeConverters(as(store));
    select(1);
    await probeConverters(as(store));
    config().resolve(OFF);
    await asking;
    expect(known(store)).toBe(true);
    arqosCallHandlers.incoming(as(store), event());
    expect(calls(store)).toHaveLength(1);
  });
});

describe('probeConverters', () => {
  it('asks for every wzz inbox, and one failure does not stop the others', async () => {
    store = build([META_INBOX, WZZ_INBOX, { ...WZZ_INBOX, id: 9 }]);
    rtcConfig.mockRejectedValueOnce(new Error('Network Error'));
    await expect(probeConverters(as(store))).resolves.toBeUndefined();
    expect(rtcConfig.mock.calls).toEqual([
      [8, 1],
      [9, 1],
    ]);
    expect(store.getState().arqosConverters).toEqual({ '1:9': true });
  });

  it('asks nothing without a wzz inbox', async () => {
    await probeConverters(as(build([META_INBOX])));
    expect(rtcConfig).not.toHaveBeenCalled();
  });
});

describe('an incoming call of an inbox not asked about yet', () => {
  const ring = (overrides?: Partial<ArqosPendingCall>) =>
    arqosCallHandlers.incoming(as(store), event(overrides));

  it('rings once the server confirms, with the deadline counted from its arrival', async () => {
    const config = holdConfig();
    ring();
    expect(calls(store)).toEqual([]);
    now.mockReturnValue(NOW + 4_000);
    config().resolve(ON);
    await flush();
    expect(rtcConfig).toHaveBeenCalledWith(8, 1);
    expect(calls(store)).toEqual([
      expect.objectContaining({ callSid: SID, media: 'wzz', ringExpiresAt: NOW + 15_000 }),
    ]);
  });

  it('rings at once when the converter is known', () => {
    store.dispatch(converterKnown({ accountId: 1, inboxId: 8, enabled: true }));
    ring();
    expect(calls(store)).toHaveLength(1);
    expect(rtcConfig).not.toHaveBeenCalled();
  });

  it('does not ring without the converter', async () => {
    rtcConfig.mockResolvedValueOnce(OFF);
    ring();
    await flush();
    ring();
    await flush();
    expect(calls(store)).toEqual([]);
    expect(rtcConfig).toHaveBeenCalledTimes(1);
  });

  it('does not ring after a failed request, and the next event asks again', async () => {
    rtcConfig.mockRejectedValueOnce(new Error('Network Error'));
    ring();
    await flush();
    expect(calls(store)).toEqual([]);
    ring();
    await flush();
    expect(rtcConfig).toHaveBeenCalledTimes(2);
    expect(calls(store)).toHaveLength(1);
  });

  it('asks once for repeated events, and keeps the deadline of the last one', async () => {
    const config = holdConfig();
    ring({ ring_seconds: 5 });
    now.mockReturnValue(NOW + 1_000);
    ring({ ring_seconds: 15 });
    config().resolve(ON);
    await flush();
    expect(rtcConfig).toHaveBeenCalledTimes(1);
    expect(calls(store)).toEqual([expect.objectContaining({ ringExpiresAt: NOW + 16_000 })]);
  });

  it('is not moved back by a pending list older than the last event', async () => {
    const config = holdConfig();
    ring();
    arqosCallHandlers.incoming(as(store), event({ ring_seconds: 9 }), NOW - 2_000);
    config().resolve(ON);
    await flush();
    expect(calls(store)).toEqual([expect.objectContaining({ ringExpiresAt: NOW + 15_000 })]);
  });

  it.each([
    ['before the event', true],
    ['during the request', false],
  ])('does not ring again once the sync drops a call reported %s', async (_, isBefore) => {
    if (isBefore) store.dispatch(addCall(placeholder));
    const config = holdConfig();
    ring();
    if (!isBefore) store.dispatch(addCall(placeholder));
    store.dispatch(removeCall(SID));
    ring();
    config().resolve(ON);
    await flush();
    expect(calls(store)).toEqual([]);
  });

  it.each<[string, () => void]>([
    ['withdrawn', () => arqosCallHandlers.withdrawn(as(store), gone)],
    ['terminated', () => arqosCallHandlers.terminated(as(store), gone, jest.fn())],
    ['followed by a logout', () => store.dispatch({ type: 'auth/logout' })],
    [
      'followed by an account switch',
      () => store.dispatch({ type: 'test/user', user: { id: 1, account_id: 2 } }),
    ],
    ['out of time', () => now.mockReturnValue(NOW + 15_000)],
  ])('does not ring when it is %s during the request', async (_, happen) => {
    const config = holdConfig();
    ring();
    happen();
    config().resolve(ON);
    await flush();
    expect(calls(store)).toEqual([]);
  });

  it('does not ring for an older pending list after a withdrawal during the request', async () => {
    const config = holdConfig();
    ring();
    arqosCallHandlers.withdrawn(as(store), gone);
    ring({ ring_seconds: 9 });
    config().resolve(ON);
    await flush();
    expect(calls(store)).toEqual([]);
  });

  it.each([
    ['removed', removeCall(SID)],
    ['dismissed', dismissCall(SID)],
  ])('does not bring back a call reported by the phone and %s meanwhile', async (_, action) => {
    store.dispatch(addCall(placeholder));
    const config = holdConfig();
    ring();
    store.dispatch(action);
    config().resolve(ON);
    await flush();
    expect(calls(store)).toEqual([]);
  });

  it('completes a call that the user is already answering, also after a withdrawal', async () => {
    store.dispatch(addCall(placeholder));
    store.dispatch(setIsJoining(SID));
    store.dispatch(markLocalCall(SID));
    const config = holdConfig();
    ring();
    arqosCallHandlers.withdrawn(as(store), gone);
    config().resolve(ON);
    await flush();
    expect(calls(store)).toEqual([expect.objectContaining({ callSid: SID, media: 'wzz' })]);
  });

  it('keeps the TURN credentials out of the store', async () => {
    ring();
    await flush();
    expect(calls(store)).toHaveLength(1);
    expect(JSON.stringify(store.getState())).not.toContain('secret');
  });
});

describe('the pending list', () => {
  it('adds Meta calls without waiting for the converter of a wzz one', async () => {
    const config = holdConfig();
    fetchPending.mockResolvedValueOnce([
      event(),
      event({ call_id: 'wacid.1', provider: 'meta', sdp: 'v=0 offer', inbox_id: 7 }),
    ]);
    await arqosCallSync.syncPending(as(store));
    expect(calls(store).map(call => call.callSid)).toEqual(['wacid.1']);
    config().resolve(ON);
    await flush();
    expect(calls(store).map(call => call.callSid)).toEqual([SID, 'wacid.1']);
  });

  it('completes a wzz call reported by the phone', async () => {
    store.dispatch(addCall(placeholder));
    fetchPending.mockResolvedValueOnce([event({ ring_seconds: 8 })]);
    await expect(arqosCallLookup.complete(as(store), SID)).resolves.toBe('ready');
    expect(calls(store)).toEqual([
      expect.objectContaining({ media: 'wzz', ringExpiresAt: NOW + 8_000 }),
    ]);
    await expect(arqosCallLookup.complete(as(store), SID)).resolves.toBe('ready');
    expect(fetchPending).toHaveBeenCalledTimes(1);
  });

  it('drops a wzz call reported by the phone when there is no converter', async () => {
    store.dispatch(addCall(placeholder));
    rtcConfig.mockResolvedValueOnce(OFF);
    fetchPending.mockResolvedValueOnce([event()]);
    await expect(arqosCallLookup.complete(as(store), SID)).resolves.toBe('gone');
    expect(calls(store)).toEqual([]);
  });

  it('keeps it ringing when the converter request fails, so that it can be asked again', async () => {
    store.dispatch(addCall(placeholder));
    rtcConfig.mockRejectedValueOnce(new Error('Network Error'));
    fetchPending.mockResolvedValue([event()]);
    await expect(arqosCallLookup.complete(as(store), SID)).rejects.toThrow();
    expect(calls(store)).toHaveLength(1);
    await expect(arqosCallLookup.complete(as(store), SID)).resolves.toBe('ready');
  });

  it('drops a call whose turn ended during the converter request', async () => {
    store.dispatch(addCall(placeholder));
    const config = holdConfig();
    fetchPending.mockResolvedValueOnce([event({ ring_seconds: 8 })]);
    const completing = arqosCallLookup.complete(as(store), SID);
    await flush();
    now.mockReturnValue(NOW + 8_000);
    config().resolve(ON);
    await expect(completing).resolves.toBe('gone');
    expect(calls(store)).toEqual([]);
  });

  it.each<[string, () => void]>([
    ['a logout', () => store.dispatch({ type: 'auth/logout' })],
    [
      'an account switch',
      () => {
        store.dispatch({ type: 'test/user', user: { id: 1, account_id: 2 } });
        store.dispatch(keepOnlyLocalCall({ leaving: 1, entering: 2 }));
      },
    ],
  ])('leaves nothing after %s during the converter request', async (_, happen) => {
    store.dispatch(addCall(placeholder));
    const config = holdConfig();
    fetchPending.mockResolvedValueOnce([event()]);
    const completing = arqosCallLookup.complete(as(store), SID);
    await flush();
    happen();
    config().resolve(ON);
    await expect(completing).resolves.toBe('gone');
    expect(calls(store)).toEqual([]);
  });

  it('does not bring back a call that ended during the converter request', async () => {
    store.dispatch(addCall(placeholder));
    const config = holdConfig();
    fetchPending.mockResolvedValueOnce([event()]);
    const completing = arqosCallLookup.complete(as(store), SID);
    await flush();
    store.dispatch(removeCall(SID));
    config().resolve(ON);
    await expect(completing).resolves.toBe('gone');
    expect(calls(store)).toEqual([]);
  });
});

describe('the secondary line', () => {
  const line = 'secondary' as const;
  const withSecondary = (inbox: typeof META_INBOX) => ({
    ...inbox,
    whatsappCallingConfig: {
      ...inbox.whatsappCallingConfig,
      secondary: { provider: 'wzz', enabled: true },
    },
  });
  const onSecondary = event({ inbox_id: 7, line });

  it('is asked about on its own', async () => {
    rtcConfig.mockResolvedValueOnce(OFF).mockResolvedValueOnce(ON);
    await expect(ensureConverter(as(store), { inboxId: 8 })).resolves.toBe(false);
    await expect(ensureConverter(as(store), { inboxId: 8, line })).resolves.toBe(true);
    expect(rtcConfig.mock.calls).toEqual([
      [8, 1],
      [8, 1, line],
    ]);
    expect(store.getState().arqosConverters).toEqual({ '1:8': false, '1:8:secondary': true });
  });

  it('is probed in every inbox that has it', async () => {
    store = build([withSecondary(META_INBOX), withSecondary(WZZ_INBOX)]);
    rtcConfig.mockRejectedValueOnce(new Error('Network Error'));
    await probeConverters(as(store));
    expect(rtcConfig.mock.calls).toEqual([
      [7, 1, line],
      [8, 1],
      [8, 1, line],
    ]);
    expect(store.getState().arqosConverters).toEqual({ '1:8': true, '1:8:secondary': true });
  });

  it('rings in a Meta inbox once its own converter is confirmed', async () => {
    // The converter of the primary says nothing.
    store.dispatch(converterKnown({ accountId: 1, inboxId: 7, enabled: false }));
    arqosCallHandlers.incoming(as(store), onSecondary);
    expect(calls(store)).toEqual([]);
    await flush();
    expect(rtcConfig.mock.calls).toEqual([[7, 1, line]]);
    expect(calls(store)).toEqual([expect.objectContaining({ inboxId: 7, media: 'wzz', line })]);
  });

  it('does not ring without its own converter, whatever the primary has', async () => {
    store.dispatch(converterKnown({ accountId: 1, inboxId: 7, enabled: true }));
    rtcConfig.mockResolvedValueOnce(OFF);
    arqosCallHandlers.incoming(as(store), onSecondary);
    await flush();
    expect(rtcConfig).toHaveBeenCalledTimes(1);
    expect(calls(store)).toEqual([]);
  });

  it.each([META_INBOX, WZZ_INBOX])('rings at once through Meta, next to %j', async inbox => {
    const secondary = { provider: 'meta', enabled: true };
    const whatsappCallingConfig = { ...inbox.whatsappCallingConfig, secondary };
    const twoLines = { ...inbox, whatsappCallingConfig };
    store = build([twoLines]);
    arqosCallHandlers.incoming(
      as(store),
      event({ inbox_id: inbox.id, line, provider: 'meta', sdp: 'v=0 offer' }),
    );
    expect(calls(store)).toEqual([
      expect.objectContaining({ inboxId: inbox.id, line, sdpOffer: 'v=0 offer' }),
    ]);
    await flush();
    expect(rtcConfig).not.toHaveBeenCalled();
  });

  it('reaches a call reported by push, which does not name it', async () => {
    store.dispatch(addCall({ ...placeholder, inboxId: 7 }));
    fetchPending.mockResolvedValueOnce([onSecondary]);
    await expect(arqosCallLookup.complete(as(store), SID)).resolves.toBe('ready');
    expect(rtcConfig.mock.calls).toEqual([[7, 1, line]]);
    expect(calls(store)).toEqual([expect.objectContaining({ media: 'wzz', line })]);
  });

  it('makes the pending list worth asking for', async () => {
    store = build([withSecondary({ ...META_INBOX, whatsappCallingConfig: { provider: 'other' } })]);
    await arqosCallSync.syncPending(as(store));
    expect(fetchPending).not.toHaveBeenCalled();
    store.dispatch(converterKnown({ accountId: 1, inboxId: 7, line, enabled: true }));
    await arqosCallSync.syncPending(as(store));
    expect(fetchPending).toHaveBeenCalledTimes(1);
  });
});
