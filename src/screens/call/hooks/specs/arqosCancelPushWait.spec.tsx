import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Platform } from 'react-native';

import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosPendingCall } from '@/services/voice/arqos/arqosCallTypes';
import { systemCall } from '@/services/voice/systemCall';
import { store, type AppDispatch } from '@/store';
import { arqosCallActions } from '@/store/call/arqosCallActions';
import { arqosCallHandlers } from '@/store/call/arqosCallHandlers';
import { arqosCallSync } from '@/store/call/arqosCallSync';
import { isWaitingForCancelPush } from '@/store/call/arqosSystemEnd';
import { setIsJoining, setSystemUuid } from '@/store/call/callSlice';
import { showToast } from '@/utils/toastUtils';

import { useSystemCallBridge } from '../useSystemCallBridge';

// The iPhone's side: the calls CallKit shows, and the events it sends to every listener.
const mockShown = new Map<string, string>();
const mockEnds: [string, string][] = [];
const mockListeners = new Set<(event: Record<string, unknown>) => void>();
const mockEmit = (event: Record<string, unknown>) =>
  [...mockListeners].forEach(listener => listener(event));
const mockEnd = (uuid: string, reason: string) => {
  const callSid = mockShown.get(uuid);
  if (!callSid) return;
  mockShown.delete(uuid);
  mockEnds.push([callSid, reason]);
  mockEmit({ type: 'ended', uuid, callSid });
};

jest.mock('../../../../../modules/chatwoot-calls/src/ChatwootCallsModule', () => ({
  __esModule: true,
  default: {
    addListener: (name: string, listener: (event: Record<string, unknown>) => void) => {
      if (name === 'onCallKitAction') mockListeners.add(listener);
      return { remove: () => mockListeners.delete(listener) };
    },
    getPendingCalls: () => [],
    callKitReady: jest.fn(),
    callKitReportIncoming: async ({ callSid }: { callSid: string }) => {
      mockShown.set(`uuid-${callSid}`, callSid);
      return `uuid-${callSid}`;
    },
    callKitEndCall: (uuid: string, reason: string) => mockEnd(uuid, reason),
    // CallKit reports the user's decline as an action.
    callKitRequestEnd: async (uuid: string) => {
      const callSid = mockShown.get(uuid);
      mockShown.delete(uuid);
      mockEnds.push([callSid!, 'by the user']);
      mockEmit({ type: 'end', uuid, callSid, backend: 'arqos', inboxId: 7, accountId: 1 });
    },
  },
}));
jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const inbox = { id: 7, callingEnabled: true, whatsappCallingConfig: { provider: 'meta' } };
  const reducer = combineReducers({
    calls,
    auth: (state = { user: { id: 1, account_id: 1, accounts: [] } }) => state,
    inboxes: (state = { ids: [7], entities: { 7: inbox } }) => state,
  });
  return {
    store: configureStore({
      reducer: (state: unknown, action: { type: string }) =>
        reducer(action.type === 'test/reset' ? undefined : state, action),
    }),
  };
});
jest.mock('@/hooks', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useSyncExternalStore } = require('react');
  const { store: calls } = require('@/store');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    useAppSelector: (selector: (state: unknown) => unknown) =>
      useSyncExternalStore(calls.subscribe, () => selector(calls.getState())),
  };
});
jest.mock('@/utils/actionCable', () => ({
  __esModule: true,
  default: { ensureConnected: jest.fn() },
}));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('react-native-permissions', () => ({ openSettings: jest.fn() }));
jest.mock('react-native-device-info', () => ({ isEmulatorSync: () => false }));
jest.mock('@/services/voice/callerInfo', () => ({
  selectCallerInfo: () => ({ name: 'Ana', phone: '', inboxName: '', avatar: '' }),
}));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/services/voice/arqos/arqosCallService', () => ({
  ArqosCallService: { pending: jest.fn(), pass: jest.fn(async () => {}) },
}));
jest.mock('@/services/voice/webrtcEngine', () => ({ webrtcEngine: {} }));

const SID = 'wacid.1';
const GONE = { message: 'CONVERSATION.CALLS.ARQOS.GONE' };
const pending = ArqosCallService.pending as jest.Mock;
const incoming = (callId = SID): ArqosPendingCall => ({
  call_id: callId,
  sdp: 'v=0 offer',
  conversation_id: 42,
  inbox_id: 7,
  account_id: 1,
  provider: 'meta',
  ring_seconds: 15,
});
const event = { call_id: SID, conversation_id: 42, account_id: 1 };
const sids = () => store.getState().calls.calls.map(call => call.callSid);
const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const ring = async (callId = SID) => {
  await act(async () => arqosCallHandlers.incoming(store, incoming(callId)));
  await pass(0);
};
const withdraw = () => act(async () => arqosCallHandlers.withdrawn(store, event));
const terminate = (status = 'completed') =>
  act(async () => arqosCallHandlers.terminated(store, { ...event, status }, jest.fn()));

const Host = () => {
  useSystemCallBridge(() => {});
  return null;
};
let host: ReactTestRenderer;
const start = async (os: 'ios' | 'android' = 'ios') => {
  jest.replaceProperty(Platform, 'OS', os);
  await act(async () => {
    host = create(<Host />);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockShown.clear();
  mockEnds.length = 0;
  store.dispatch({ type: 'test/reset' });
  pending.mockReset().mockResolvedValue([]);
});
afterEach(async () => {
  await pass(5_000);
  await act(async () => host.unmount());
  // Every wait took its listener away.
  expect(mockListeners.size).toBe(0);
  jest.useRealTimers();
});

describe('a ringing call that the server ends', () => {
  beforeEach(async () => {
    await start();
    await ring();
    expect([...mockShown.values()]).toEqual([SID]);
  });

  it.each([
    ['withdrawn', withdraw, 'unanswered'],
    ['terminated', () => terminate(), 'answered_elsewhere'],
    [
      'no longer listed',
      async () => {
        await pass(2_000);
        await act(() => arqosCallSync.syncPending(store, { isPoll: true }));
      },
      'unanswered',
    ],
  ])('when %s, leaves the app at once and the system after 1.5 s', async (_, end, reason) => {
    await end();
    expect(sids()).toEqual([]);
    await pass(1_499);
    expect(mockEnds).toEqual([]);
    await pass(1);
    expect(mockEnds).toEqual([[SID, reason]]);
  });

  it('is left to the cancel push that comes in time', async () => {
    await withdraw();
    await pass(400);
    await act(async () => mockEnd(`uuid-${SID}`, 'by the push'));
    await pass(5_000);
    expect(mockEnds).toEqual([[SID, 'by the push']]);
  });

  it('waits once for both events of the same end', async () => {
    await withdraw();
    await pass(500);
    await terminate();
    await pass(1_000);
    expect(mockEnds).toEqual([[SID, 'unanswered']]);
  });

  it('tells the user who answers during the wait that it is gone', async () => {
    await withdraw();
    await act(async () => mockEmit({ type: 'answer', uuid: `uuid-${SID}`, callSid: SID }));
    expect(mockEnds).toEqual([[SID, 'answered_elsewhere']]);
    expect((showToast as jest.Mock).mock.calls).toEqual([[GONE]]);
    expect(store.getState().calls).toMatchObject({ calls: [], isJoining: false });
  });

  it('is not ended again after the user declines during the wait', async () => {
    await withdraw();
    await act(async () => {
      await jest
        .requireMock('../../../../../modules/chatwoot-calls/src/ChatwootCallsModule')
        .default.callKitRequestEnd(`uuid-${SID}`);
    });
    await pass(5_000);
    expect(mockEnds).toEqual([[SID, 'by the user']]);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('ends at once when another call starts to ring, which is not touched', async () => {
    await withdraw();
    await pass(300);
    await ring('wacid.2');
    expect(mockEnds).toEqual([[SID, 'unanswered']]);
    await pass(5_000);
    expect(sids()).toEqual(['wacid.2']);
    expect([...mockShown.values()]).toEqual(['wacid.2']);
  });

  it('rings on when the server lists it again during the wait', async () => {
    await pass(2_000);
    await act(() => arqosCallSync.syncPending(store, { isPoll: true }));
    expect(sids()).toEqual([]);
    await ring();
    await pass(3_000);
    expect(mockEnds).toEqual([]);
    expect(sids()).toEqual([SID]);
    // Its next end is a new one.
    await withdraw();
    await pass(1_500);
    expect(mockEnds).toEqual([[SID, 'unanswered']]);
  });
});

describe('the end that waits', () => {
  beforeEach(async () => {
    await start();
    await ring();
    await withdraw();
    expect(mockEnds).toEqual([]);
  });
  const expectTheEnd = async () => {
    await pass(1_500);
    expect(mockEnds).toEqual([[SID, 'unanswered']]);
  };

  it('still comes after a logout', async () => {
    await act(async () => {
      store.dispatch({ type: 'test/reset' });
    });
    await expectTheEnd();
  });

  it('still comes after the call screen unmounts', async () => {
    await act(async () => host.unmount());
    await expectTheEnd();
  });

  it('is dropped on a reset of CallKit, which has no call left to end', async () => {
    await act(async () => mockEmit({ type: 'reset' }));
    await pass(5_000);
    expect(mockEnds).toEqual([]);
  });

  it('gives way to a decline, which passes the call exactly once', async () => {
    await act(async () => {
      await jest
        .requireMock('../../../../../modules/chatwoot-calls/src/ChatwootCallsModule')
        .default.callKitRequestEnd(`uuid-${SID}`);
    });
    await pass(5_000);
    expect((ArqosCallService.pass as jest.Mock).mock.calls).toEqual([[7, SID, 1]]);
    expect(mockEnds).toEqual([[SID, 'by the user']]);
  });
});

describe('ends without a wait', () => {
  it('when the user declines', async () => {
    await start();
    await ring();
    await act(() => systemCall.end(store, store.getState().calls.calls[0]));
    expect(mockEnds).toEqual([[SID, 'by the user']]);
  });

  it('when the ring deadline passes on the phone', async () => {
    await start();
    await ring();
    await pass(15_000);
    await act(async () => {
      await (store.dispatch as AppDispatch)(arqosCallActions.expire(SID));
    });
    expect(mockEnds).toEqual([[SID, 'remote']]);
  });

  it('when the call is being answered', async () => {
    await start();
    await ring();
    await act(async () => {
      store.dispatch(setIsJoining(SID));
    });
    await terminate();
    expect(mockEnds).toEqual([[SID, 'answered_elsewhere']]);
  });
});

it('does not wait on Android', async () => {
  await start('android');
  await ring();
  // Android has none; this leaves the platform as the only reason not to wait.
  store.dispatch(setSystemUuid({ callSid: SID, systemUuid: 'uuid' }));
  const [call] = store.getState().calls.calls;
  await withdraw();
  expect(sids()).toEqual([]);
  expect(isWaitingForCancelPush(call)).toBe(false);
});
