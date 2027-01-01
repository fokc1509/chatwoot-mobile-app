import { readFileSync } from 'fs';

import actionCable from '../actionCable';
import { socketConnection } from '../socketConnection';

// One set of listeners for each connection, in the order they were made.
const mockConnections: Record<string, () => void>[] = [];
jest.mock('@kesha-antonov/react-native-action-cable', () => ({
  ActionCable: {
    createConsumer: () => ({ subscriptions: { create: jest.fn() }, disconnect: jest.fn() }),
  },
  Cable: class {
    setChannel() {
      const listeners: Record<string, () => void> = {};
      mockConnections.push(listeners);
      return {
        on: (name: string, listener: () => void) => {
          listeners[name] = listener;
        },
      };
    }
  },
}));
jest.mock('@/store', () => ({ store: { dispatch: jest.fn(), getState: jest.fn() } }));
jest.mock('@/store/call/arqosConverter', () => ({ probeConverters: jest.fn() }));
jest.mock('@/store/call/arqosOutboundActions', () => ({ checkOutboundPickup: jest.fn() }));
jest.mock('@/store/call/arqosCallSync', () => ({ arqosCallSync: { syncPending: jest.fn() } }));

const told: boolean[] = [];
let unsubscribe: () => void;
let connectors: { disconnect: () => void }[];
const connect = (accountId: number) => {
  connectors.push(
    actionCable.init({ pubSubToken: 't', webSocketUrl: 'ws://localhost', accountId, userId: 7 }),
  );
  return mockConnections[mockConnections.length - 1];
};

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  connectors = [];
  socketConnection.set(false);
  told.splice(0);
  unsubscribe = socketConnection.subscribe(up => told.push(up));
});
afterEach(() => {
  unsubscribe();
  connectors.forEach(connector => connector.disconnect());
  jest.restoreAllMocks();
});

it('tells of each connection and of its loss', () => {
  const connection = connect(1);
  expect(socketConnection.isUp()).toBe(false);
  connection.connected();
  connection.disconnected();
  connection.connected();
  connection.connected();
  expect(told).toEqual([true, false, true, true]);
  expect(socketConnection.isUp()).toBe(true);
});

it('the connection of the previous account says nothing of the new one', () => {
  const before = connect(1);
  before.connected();
  const now = connect(2);
  expect(told).toEqual([true, false]);
  now.connected();
  before.disconnected();
  before.connected();
  expect(told).toEqual([true, false, true]);
});

// The mock accepts any name: these are the ones the library uses.
it('listens to the names the library gives', () => {
  const library = 'node_modules/@kesha-antonov/react-native-action-cable';
  const source = readFileSync(`${library}/dist/action_cable/subscription.js`, 'utf8');
  const connection = connect(1);
  ['connected', 'disconnected'].forEach(name => {
    expect(source).toContain(`this.emit("${name}")`);
    expect(connection[name]).toBeDefined();
  });
});
