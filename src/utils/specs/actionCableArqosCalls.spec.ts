import { mediaDevices } from 'react-native-webrtc';

import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import { attachCallSessionCore } from '@/services/voice/callSessionCore';
import { pendingJoin } from '@/services/voice/pendingJoins';
import { systemCall } from '@/services/voice/systemCall';
import * as engineModule from '@/services/voice/webrtcEngine';
import { webrtcEngine } from '@/services/voice/webrtcEngine';
import { store } from '@/store';
import { arqosCallSync } from '@/store/call/arqosCallSync';
import { arqosOutboundActions } from '@/store/call/arqosOutboundActions';
import { selectArqosCallPermission } from '@/store/call/arqosPermissionSlice';
import { callActions } from '@/store/call/callActions';
import { setSystemUuid } from '@/store/call/callSlice';

import native from '../../../modules/chatwoot-calls/src/ChatwootCallsModule';
import actionCable from '../actionCable';

type Receive = (message: { event: string; data: unknown }) => void;
const mockChannel: { receive: Receive } = { receive: () => {} };

jest.mock('@kesha-antonov/react-native-action-cable', () => ({
  ActionCable: {
    createConsumer: () => ({ subscriptions: { create: jest.fn() }, disconnect: jest.fn() }),
  },
  Cable: class {
    setChannel() {
      return {
        on: (name: string, listener: Receive) => {
          if (name === 'received') mockChannel.receive = listener;
        },
      };
    }
    channel() {
      return { perform: jest.fn() };
    }
  },
}));
jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  const arqosPermissions = require('@/store/call/arqosPermissionSlice').default;
  const arqosConverters = require('@/store/call/arqosConverterSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  // The user is offline: the Arqos server rings an offline assignee anyway.
  const user = { id: 1, account_id: 1, accounts: [{ id: 1, availability: 'offline' }] };
  const reducer = combineReducers({
    calls,
    arqosPermissions,
    arqosConverters,
    auth: (state = { user }) => state,
    inboxes: (state = { ids: [7], entities: { 7: { id: 7 } } }) => state,
  });
  return {
    store: configureStore({
      reducer: (state: unknown, action: { type: string }) =>
        reducer(action.type === 'test/reset' ? undefined : state, action),
    }),
  };
});
jest.mock('react-native-device-info', () => ({ isEmulatorSync: () => false }));
jest.mock('@/services/voice/callerInfo', () => ({
  selectCallerInfo: () => ({ name: 'Ana', phone: '', inboxName: '', avatar: '' }),
}));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('react-native-incall-manager', () => ({
  default: { setForceSpeakerphoneOn: jest.fn(), start: jest.fn(), stop: jest.fn() },
}));
jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: {
    connect: jest.fn(async () => ({ kind: 'ringing', callId: 'wacid.out', inboxId: 7 })),
    preAccept: jest.fn(async () => {}),
    accept: jest.fn(async () => {}),
    pass: jest.fn(async () => {}),
    terminate: jest.fn(async () => {}),
    callState: jest.fn(async () => ({})),
    pending: jest.fn(async () => []),
    rtcConfig: jest.fn(async () => ({ enabled: false })),
  },
}));
jest.mock('../../../modules/chatwoot-calls/src/ChatwootCallsModule', () => ({
  __esModule: true,
  default: {
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    callKitEndCall: jest.fn(),
    currentAudioRoute: jest.fn(() => ({ current: 'earpiece', available: [] })),
  },
}));

const SID = 'wacid.1';
const incoming = (overrides: Record<string, unknown> = {}) =>
  mockChannel.receive({
    event: 'whatsapp_call.incoming',
    data: {
      call_id: SID,
      sdp: 'v=0 offer',
      from: '+5511999990000',
      conversation_id: 42,
      inbox_id: 7,
      account_id: 1,
      contact_name: 'Ana',
      provider: 'meta',
      ring_seconds: 15,
      ...overrides,
    },
  });
const send = (event: string, data: Record<string, unknown> = {}) =>
  mockChannel.receive({
    event,
    data: { call_id: SID, conversation_id: 42, account_id: 1, ...data },
  });

const calls = () => store.getState().calls;
const flush = () => new Promise(resolve => setImmediate(resolve));
const settle = async () => {
  for (let i = 0; i < 5; i += 1) await flush();
};
const lastTrack = async () => {
  const { results } = (mediaDevices.getUserMedia as jest.Mock).mock;
  return (await results[results.length - 1].value).getTracks()[0];
};
const holdClaim = () => {
  let settleClaim!: { resolve: () => void; reject: (error: unknown) => void };
  (ArqosCallService.preAccept as jest.Mock).mockImplementationOnce(
    () => new Promise<void>((resolve, reject) => (settleClaim = { resolve, reject })),
  );
  return () => settleClaim;
};

let detach: () => void;
let connection: { disconnect: () => void };

beforeEach(() => {
  jest.clearAllMocks();
  store.dispatch({ type: 'test/reset' });
  detach = attachCallSessionCore();
  connection = actionCable.init({
    pubSubToken: 'token',
    webSocketUrl: 'ws://localhost',
    accountId: 1,
    userId: 1,
  });
});
afterEach(async () => {
  await store.dispatch(callActions.endCall());
  connection.disconnect();
  detach();
  await webrtcEngine.hangup();
});

test('an incoming event rings, also for an offline user', () => {
  incoming();
  expect(calls().calls).toEqual([
    expect.objectContaining({ callSid: SID, backend: 'arqos', isActive: false }),
  ]);
});

test('a repeated incoming event only moves the deadline', () => {
  incoming({ ring_seconds: 5 });
  const [first] = calls().calls;
  incoming({ ring_seconds: 15, contact_name: 'Outro' });
  expect(calls().calls).toHaveLength(1);
  expect(calls().calls[0]).toEqual({ ...first, ringExpiresAt: calls().calls[0].ringExpiresAt });
  expect(calls().calls[0].ringExpiresAt).toBeGreaterThan(first.ringExpiresAt!);
});

test('a repeated incoming event does not reset an answered call', async () => {
  incoming();
  await systemCall.answer(store, calls().calls[0]);
  const [answered] = calls().calls;
  incoming();
  expect(calls().calls).toEqual([answered]);
  expect(answered.isActive).toBe(true);
});

test('invalid events never ring', () => {
  incoming({ sdp: undefined });
  incoming({ ring_seconds: 0 });
  expect(calls().calls).toEqual([]);
});

test('a wzz call rings only when its inbox has a converter', async () => {
  incoming({ provider: 'wzz', sdp: null });
  await settle();
  expect(calls().calls).toEqual([]);
  (ArqosCallService.rtcConfig as jest.Mock).mockResolvedValueOnce({
    enabled: true,
    iceServers: [{ urls: 'turn:x' }],
  });
  incoming({ provider: 'wzz', sdp: null, call_id: 'wzz.2', inbox_id: 8 });
  await settle();
  expect(calls().calls).toEqual([
    expect.objectContaining({ callSid: 'wzz.2', media: 'wzz', isActive: false }),
  ]);
  // The server may send the pickup just after the end.
  send('whatsapp_call.terminated', { call_id: 'wzz.2' });
  send('whatsapp_call.accepted', { call_id: 'wzz.2' });
  expect(calls()).toMatchObject({ calls: [], localCallSid: null });
});

test('a withdrawn ring leaves the store, then the system screen, and does not ring again', () => {
  jest.useFakeTimers({ doNotFake: ['setImmediate'] });
  incoming();
  store.dispatch(setSystemUuid({ callSid: SID, systemUuid: 'uuid' }));
  send('whatsapp_call.withdrawn');
  expect(calls().calls).toEqual([]);
  // The cancel push has 1.5 s to end it there.
  expect(native!.callKitEndCall).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1_500);
  jest.useRealTimers();
  expect(native!.callKitEndCall).toHaveBeenCalledWith('uuid', 'unanswered');
  incoming();
  expect(calls().calls).toEqual([]);
});

test('a withdrawal during the claim leaves the outcome to the server', async () => {
  const claim = holdClaim();
  incoming();
  const joining = systemCall.answer(store, calls().calls[0]);
  await settle();
  send('whatsapp_call.withdrawn');
  expect(calls().calls).toHaveLength(1);
  claim().reject({ response: { status: 404 } });
  await joining;
  await settle();
  expect(calls()).toMatchObject({ calls: [], isJoining: false, localCallSid: null });
  expect((await lastTrack()).stop).toHaveBeenCalled();
  expect(pendingJoin(SID)).toBeUndefined();
});

test.each([['resolve' as const], ['reject' as const]])(
  'a termination during the claim leaves nothing behind (claim: %s)',
  async outcome => {
    const claim = holdClaim();
    incoming();
    const joining = systemCall.answer(store, calls().calls[0]);
    await settle();
    store.dispatch(setSystemUuid({ callSid: SID, systemUuid: 'uuid' }));
    send('whatsapp_call.terminated', { status: 'completed' });
    // Everything the user sees or hears stops before the server answers.
    expect(calls().calls).toEqual([]);
    expect((await lastTrack()).stop).toHaveBeenCalled();
    expect(native!.callKitEndCall).toHaveBeenCalledWith('uuid', 'remote');

    claim()[outcome]({ response: { status: 409 } });
    await expect(joining).resolves.toEqual({ status: 'already_ended' });
    await settle();
    expect(calls()).toMatchObject({ calls: [], isJoining: false, localCallSid: null });
    expect(pendingJoin(SID)).toBeUndefined();
    incoming();
    expect(calls().calls).toEqual([]);
  },
);

test('a termination ends the active call', async () => {
  incoming();
  await systemCall.answer(store, calls().calls[0]);
  send('whatsapp_call.terminated', { status: 'completed' });
  await settle();
  expect(calls()).toMatchObject({ calls: [], localCallSid: null });
  expect((await lastTrack()).stop).toHaveBeenCalled();
  expect(ArqosCallService.terminate).not.toHaveBeenCalled();
});

test('a conversation of another agent does not hide the ringing call', () => {
  incoming();
  mockChannel.receive({
    event: 'conversation.updated',
    data: { id: 42, account_id: 1, messages: [], meta: { sender: {}, assignee: { id: 2 } } },
  });
  mockChannel.receive({
    event: 'assignee.changed',
    data: { id: 42, account_id: 1, messages: [], meta: { sender: {}, assignee: { id: 2 } } },
  });
  expect(calls().calls).toHaveLength(1);
});

test('ending from the call screen while the claim is in flight ends it on the server', async () => {
  const claim = holdClaim();
  incoming();
  const joining = systemCall.answer(store, calls().calls[0]);
  await settle();
  await systemCall.end(store, calls().calls[0]);
  claim().resolve();
  await joining;
  await settle();
  expect(calls()).toMatchObject({ calls: [], isJoining: false, localCallSid: null });
  expect(ArqosCallService.terminate).toHaveBeenCalledTimes(1);
  expect(ArqosCallService.pass).not.toHaveBeenCalled();
});

test('a lost connection ends the call on the server', async () => {
  jest.useFakeTimers({ doNotFake: ['setImmediate'] });
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { RTCPeerConnection } = require('react-native-webrtc');
    const addTrack = jest.spyOn(RTCPeerConnection.prototype, 'addTrack');
    incoming();
    await systemCall.answer(store, calls().calls[0]);
    const pc = addTrack.mock.contexts[0] as {
      connectionState: string;
      onconnectionstatechange: () => void;
    };
    addTrack.mockRestore();
    pc.connectionState = 'failed';
    pc.onconnectionstatechange();
    jest.advanceTimersByTime(5_000);
    await settle();
    expect(calls().calls).toEqual([]);
    expect(ArqosCallService.terminate).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

test('an answer to a call made here reaches its audio, and one from elsewhere does not', async () => {
  const applyAnswer = jest.spyOn(webrtcEngine, 'applyAnswer').mockResolvedValue(undefined);
  await store
    .dispatch(arqosOutboundActions.start({ accountId: 1, conversationDisplayId: 42, inboxId: 7 }))
    .unwrap();
  send('whatsapp_call.answer', { call_id: 'wacid.web', sdp: 'v=0 other' });
  send('whatsapp_call.answer', { call_id: 'wacid.out', sdp: 'v=0 answer' });
  expect(applyAnswer.mock.calls).toEqual([['v=0 answer']]);
  applyAnswer.mockRestore();
  send('whatsapp_call.terminated', { call_id: 'wacid.out' });
  await settle();
  expect(calls()).toMatchObject({ calls: [], localCallSid: null });
  expect((await lastTrack()).stop).toHaveBeenCalled();
});

test('the contact picking up reaches the call, and their phone ringing changes nothing', async () => {
  const setHandler = jest.spyOn(engineModule, 'setWebrtcConnectedHandler');
  (ArqosCallService.connect as jest.Mock).mockResolvedValueOnce({
    kind: 'ringing',
    callId: 'wacid.out',
    inboxId: 7,
    hasPickupEvent: true,
  });
  await store
    .dispatch(arqosOutboundActions.start({ accountId: 1, conversationDisplayId: 42, inboxId: 7 }))
    .unwrap();
  setHandler.mock.lastCall![0]!();
  setHandler.mockRestore();
  send('whatsapp_call.ringing', { call_id: 'wacid.out' });
  expect(calls().calls[0].isActive).toBe(false);
  send('whatsapp_call.accepted', { call_id: 'wacid.out' });
  expect(calls().calls[0].isActive).toBe(true);
});

test('a reconnected socket asks whether the contact picked up meanwhile', async () => {
  (ArqosCallService.connect as jest.Mock).mockResolvedValueOnce({
    kind: 'ringing',
    callId: 'wacid.out',
    inboxId: 7,
    hasPickupEvent: true,
  });
  await store
    .dispatch(arqosOutboundActions.start({ accountId: 1, conversationDisplayId: 42, inboxId: 7 }))
    .unwrap();
  expect(ArqosCallService.callState).not.toHaveBeenCalled();
  const syncPending = jest.spyOn(arqosCallSync, 'syncPending').mockResolvedValue(undefined);
  (connection as unknown as { onConnected: () => void }).onConnected();
  expect(ArqosCallService.callState).toHaveBeenCalledWith(42, 1);
  expect(syncPending).toHaveBeenCalledTimes(1);
  syncPending.mockRestore();
  await settle();
});

test('an answer to a permission request reaches the store', async () => {
  (ArqosCallService.connect as jest.Mock).mockResolvedValueOnce({
    kind: 'permission_required',
    inboxId: 7,
    line: 'primary',
    requested: true,
    alternate: null,
  });
  await store
    .dispatch(arqosOutboundActions.start({ accountId: 1, conversationDisplayId: 42, inboxId: 7 }))
    .unwrap();
  expect((await lastTrack()).stop).toHaveBeenCalled();
  send('whatsapp_call.permission_update', { inbox_id: 7, status: 'APPROVED' });
  expect(selectArqosCallPermission(store.getState(), 1, 42)).toBe('approved');
});
