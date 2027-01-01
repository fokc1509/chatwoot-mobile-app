import { store } from '@/store';
import { arqosCallSync } from '@/store/call/arqosCallSync';
import { probeConverters } from '@/store/call/arqosConverter';

import actionCable from '../actionCable';

const mockListeners: Record<string, () => void> = {};

jest.mock('@kesha-antonov/react-native-action-cable', () => ({
  ActionCable: {
    createConsumer: () => ({ subscriptions: { create: jest.fn() }, disconnect: jest.fn() }),
  },
  Cable: class {
    setChannel() {
      return {
        on: (name: string, listener: () => void) => {
          mockListeners[name] = listener;
        },
      };
    }
  },
}));
jest.mock('@/store', () => ({ store: { getState: jest.fn(), dispatch: jest.fn() } }));
jest.mock('@/store/call/arqosConverter', () => ({ probeConverters: jest.fn(async () => {}) }));
jest.mock('@/store/call/arqosCallSync', () => ({ arqosCallSync: { syncPending: jest.fn() } }));

test('every connection of the socket recovers the ringing Arqos calls and the converters', () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  const connection = actionCable.init({
    pubSubToken: 'token',
    webSocketUrl: 'ws://localhost',
    accountId: 1,
    userId: 1,
  });
  expect(arqosCallSync.syncPending).not.toHaveBeenCalled();
  mockListeners.connected();
  mockListeners.connected();
  expect(arqosCallSync.syncPending).toHaveBeenCalledTimes(2);
  expect(arqosCallSync.syncPending).toHaveBeenCalledWith(store);
  expect(probeConverters).toHaveBeenCalledTimes(2);
  expect(probeConverters).toHaveBeenCalledWith(store);
  connection.disconnect();
});
