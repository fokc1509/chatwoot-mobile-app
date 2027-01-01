import { store } from '@/store';
import { leadReload } from '@/store/lead/leadReload';

import actionCable from '../actionCable';

type Listener = (message?: { event: string; data: unknown }) => void;
const mockListeners: Record<string, Listener> = {};

jest.mock('@kesha-antonov/react-native-action-cable', () => ({
  ActionCable: {
    createConsumer: () => ({ subscriptions: { create: jest.fn() }, disconnect: jest.fn() }),
  },
  Cable: class {
    setChannel() {
      return {
        on: (name: string, listener: Listener) => {
          mockListeners[name] = listener;
        },
      };
    }
  },
}));
jest.mock('@/store', () => ({
  store: {
    dispatch: jest.fn(),
    getState: jest.fn(() => ({ auth: { user: { id: 7 } }, calls: { calls: [] } })),
  },
}));
jest.mock('@/store/call/arqosConverter', () => ({ probeConverters: jest.fn() }));
jest.mock('@/store/call/arqosOutboundActions', () => ({ checkOutboundPickup: jest.fn() }));
jest.mock('@/store/call/arqosCallSync', () => ({ arqosCallSync: { syncPending: jest.fn() } }));

const conversation = {
  id: 42,
  account_id: 1,
  inbox_id: 5,
  meta: { assignee: { id: 7 }, assignee_type: 'User' },
};
const message = {
  id: 900,
  account_id: 1,
  inbox_id: 5,
  conversation_id: 42,
  conversation: { assignee_id: 7, last_activity_at: 123 },
};

const receive = (event: string, data: unknown) => mockListeners.received({ event, data });
const dispatched = () => (store.dispatch as jest.Mock).mock.calls.map(([action]) => action.type);

const CONVERSATION_EVENTS: [string, string[]][] = [
  ['conversation.created', ['conversation/addConversation', 'contact/addContact']],
  ['conversation.updated', ['conversation/updateConversation', 'contact/addContact']],
  ['conversation.status_changed', ['conversation/updateConversation']],
  ['assignee.changed', ['conversation/updateConversation']],
];

let onEvent: jest.SpyInstance;
let request: jest.SpyInstance;
let connection: { disconnect: () => void };

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  onEvent = jest.spyOn(leadReload, 'onEvent');
  request = jest.spyOn(leadReload, 'request');
  connection = actionCable.init({
    pubSubToken: 'token',
    webSocketUrl: 'ws://localhost',
    accountId: 1,
    userId: 7,
  });
});
afterEach(() => {
  connection.disconnect();
  jest.restoreAllMocks();
});

it.each(CONVERSATION_EVENTS)('%s tells the leads and dispatches as before', (event, actions) => {
  receive(event, conversation);

  expect(onEvent.mock.calls).toEqual([[{ displayId: 42, assigneeIds: [7] }]]);
  expect(dispatched()).toEqual(actions);
});

it.each([
  ['without an assignee', { assignee: null, assignee_type: null }],
  ['with a bot, whose id is not of a user', { assignee: { id: 7 }, assignee_type: 'AgentBot' }],
])('a conversation %s goes without assignees', (_, meta) => {
  receive('conversation.status_changed', { ...conversation, meta });

  expect(onEvent.mock.calls).toEqual([[{ displayId: 42, assigneeIds: [] }]]);
});

it('a conversation without meta does not break what the event already did', () => {
  receive('conversation.status_changed', { ...conversation, meta: undefined });

  expect(dispatched()).toEqual(['conversation/updateConversation']);
  expect(onEvent.mock.calls).toEqual([[{ displayId: 42, assigneeIds: [] }]]);
});

it.each([
  ['with an assignee', message, [7]],
  [
    'without an assignee',
    { ...message, conversation: { assignee_id: null, last_activity_at: 123 } },
    [],
  ],
  ['without the conversation', { ...message, conversation: undefined }, []],
])('message.created %s tells the display id of the conversation', (_, data, assigneeIds) => {
  receive('message.created', data);

  expect(onEvent.mock.calls).toEqual([[{ displayId: 42, assigneeIds }]]);
  expect(dispatched()).toEqual([
    'conversation/updateConversationLastActivity',
    'conversation/addOrUpdateMessage',
  ]);
});

it('the other events and the ones of another account tell nothing', () => {
  receive('message.updated', message);
  receive('conversation.read', conversation);
  receive('conversation.updated', { ...conversation, account_id: 2 });

  expect(onEvent).not.toHaveBeenCalled();
});

it('every connection of the socket asks for a reload', () => {
  mockListeners.connected();
  mockListeners.connected();

  expect(request).toHaveBeenCalledTimes(2);
  expect(onEvent).not.toHaveBeenCalled();
});
