import { runCallSessionTask } from '../callSessionTask';
import { trackActionDrain } from '../pendingJoins';

const mockDetach = jest.fn();
jest.mock('@/store', () => ({
  store: {
    getState: () => ({
      auth: { user: { id: 1, account_id: 1 } },
      calls: { calls: [], isJoining: false, localCallSid: null },
    }),
    subscribe: () => () => {},
  },
  persistor: { getState: () => ({ bootstrapped: true }), subscribe: jest.fn() },
}));
jest.mock('@/services/voice/chatwootCalls', () => ({ reportNativeCallState: jest.fn() }));
jest.mock('@/utils/callNotifications', () => ({ discardPendingCallActions: jest.fn() }));
jest.mock('../callSessionCore', () => ({
  applyPendingCallAction: jest.fn(async () => {}),
  attachCallSessionCore: () => mockDetach,
}));
jest.mock('@/utils/actionCable', () => ({
  __esModule: true,
  default: { isInitialised: () => true, ensureConnected: jest.fn() },
}));

const flush = () => new Promise(resolve => setImmediate(resolve));

test('keeps JavaScript alive until the end of a call that goes on in the background', async () => {
  let finish!: () => void;
  trackActionDrain(new Promise<void>(resolve => (finish = resolve)));
  const task = runCallSessionTask();
  await flush();
  expect(mockDetach).not.toHaveBeenCalled();
  finish();
  await task;
  expect(mockDetach).toHaveBeenCalledTimes(1);
});
