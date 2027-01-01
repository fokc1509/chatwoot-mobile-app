import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import React from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { CACHE_LIMIT, useConversationInPane } from '@/hooks/useConversationCache';
import { ArqosInterfaceHost } from '@/navigation/tabs/ArqosInterfaceHost';
import { arqosInterfaceActions } from '@/store/arqos-interface/arqosInterfaceActions';
import { ArqosInterfaceService } from '@/store/arqos-interface/arqosInterfaceService';
import arqosInterfaceReducer, { setPreference } from '@/store/arqos-interface/arqosInterfaceSlice';
import { assignableAgentActions } from '@/store/assignable-agent/assignableAgentActions';
import assignableAgentReducer from '@/store/assignable-agent/assignableAgentSlice';
import { IncomingCallActions } from '@/screens/call/components/IncomingCallActions';
import { selectCallConversationId } from '@/store/call/arqosCallSelectors';
import callReducer, { addCall } from '@/store/call/callSlice';
import type { LiveCall } from '@/store/call/callTypes';
import contactReducer, { addContact } from '@/store/contact/contactSlice';
import conversationReducer, { updateConversation } from '@/store/conversation/conversationSlice';
import { fetchLeads } from '@/store/lead/leadActions';
import { LeadService } from '@/store/lead/leadService';
import leadReducer from '@/store/lead/leadSlice';

// Real store and navigation: what is checked is what stays in the store, which the phone saves.
jest.mock('@/store/arqos-interface/arqosInterfaceService', () => ({
  ArqosInterfaceService: { acesso: jest.fn() },
}));
jest.mock('@/store/lead/leadService', () => ({ LeadService: { list: jest.fn() } }));
// What draws the buttons of a call.
jest.mock('@/svg-icons', () => ({ AnswerGlyph: () => null, EndGlyph: () => null }));
jest.mock('@/screens/call/constants/callTheme', () => ({ useCallTheme: () => ({}) }));
jest.mock('@/screens/call/components/CallSurface', () => ({ CALL_GLASS: false }));
jest.mock('@/screens/call/components/WideActionButton', () => ({ WideActionButton: () => null }));

const SERVER = 'https://atendimento.arqos.online/';
const KEY = `${SERVER}|7|1`;
const reducer = combineReducers({
  auth: (
    state: { user: { id: number; account_id: number } | null; headers: object } = {
      user: { id: 7, account_id: 1 },
      headers: {},
    },
    action: { type: string; user?: { id: number; account_id: number } | null },
  ) => (action.type === 'test/user' ? { ...state, user: action.user ?? null } : state),
  settings: (state = { installationUrl: SERVER }) => state,
  arqosInterface: arqosInterfaceReducer,
  leads: leadReducer,
  calls: callReducer,
  conversations: conversationReducer,
  contacts: contactReducer,
  assignableAgents: assignableAgentReducer,
});
const createStore = (on: boolean) =>
  configureStore({
    reducer,
    preloadedState: { arqosInterface: { access: { [KEY]: true }, preference: { [KEY]: on } } },
  });
let mockStore: ReturnType<typeof createStore>;
jest.mock('@/hooks', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useSyncExternalStore } = require('react');
  return {
    useAppDispatch: () => mockStore.dispatch,
    useAppSelector: (selector: (state: unknown) => unknown) =>
      useSyncExternalStore(mockStore.subscribe, () => selector(mockStore.getState())),
  };
});

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Conversation 20 is of contact 1020, in inbox 5. As the socket brings it. */
const arrive = (id: number, { inboxId = 5, messages = [] as object[] } = {}) => {
  const sender = { id: 1000 + id, name: `Contact ${id}` };
  mockStore.dispatch(updateConversation({ id, inboxId, messages, meta: { sender } }));
  mockStore.dispatch(addContact(sender));
};
/** As the app creates it: the time in seconds. */
const unsent = (status: 'failed' | 'progress', age = 0) => ({
  id: `uuid-${status}-${age}`,
  status,
  createdAt: Math.floor((Date.now() - age) / 1000),
});
const agentsOf = (inboxId: number) =>
  mockStore.dispatch(
    assignableAgentActions.fetchAgents.fulfilled({ inboxIds: [inboxId], agents: [] }, '', {
      inboxIds: [inboxId],
    }),
  );
const held = () => {
  const { conversations, contacts, assignableAgents } = mockStore.getState();
  return {
    conversations: conversations.ids,
    contacts: contacts.ids,
    agents: Object.keys(assignableAgents.records),
  };
};
const EMPTY = { conversations: [], contacts: [], agents: [] };

type Screens = {
  Tab: { pane?: number } | undefined;
  ChatScreen: { conversationId: number };
  ContactDetails: { conversationId?: number; contactId?: number };
};
const Stack = createNativeStackNavigator<Screens>();
const navigation = createNavigationContainerRef<Screens>();
const Blank = () => null;
const Tab = ({ route }: { route: { params?: { pane?: number } } }) => {
  useConversationInPane(route.params?.pane ?? null);
  return null;
};

let listeners: Set<(status: AppStateStatus) => void>;
const goTo = (status: AppStateStatus) =>
  act(async () => {
    AppState.currentState = status;
    [...listeners].forEach(listener => listener(status));
  });
const awayFor = async (ms: number) => {
  await goTo('inactive');
  await goTo('background');
  jest.setSystemTime(Date.now() + ms);
  await goTo('active');
};

let tree: ReactTestRenderer;
type Route = { [Name in keyof Screens]: { name: Name; params?: Screens[Name] } }[keyof Screens];
const launch = async ({
  on = true,
  routes = [{ name: 'Tab' }] as Route[],
  before = () => {},
} = {}) => {
  mockStore = createStore(on);
  before();
  await act(async () => {
    tree = create(
      <NavigationContainer ref={navigation} initialState={{ routes }}>
        <Stack.Navigator>
          <Stack.Screen name="Tab" component={Tab} />
          <Stack.Screen name="ChatScreen" component={Blank} />
          <Stack.Screen name="ContactDetails" component={Blank} />
        </Stack.Navigator>
        <ArqosInterfaceHost />
      </NavigationContainer>,
    );
  });
};
const teamInCache = () => {
  arrive(20);
  arrive(21, { inboxId: 6 });
  arrive(22);
  agentsOf(5);
  agentsOf(6);
};

beforeEach(() => {
  jest.useFakeTimers();
  AppState.currentState = 'active';
  listeners = new Set();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    listeners.add(listener as (status: AppStateStatus) => void);
    return {
      remove: () => void listeners.delete(listener as (status: AppStateStatus) => void),
    } as ReturnType<typeof AppState.addEventListener>;
  });
  (ArqosInterfaceService.acesso as jest.Mock).mockResolvedValue({
    pode_usar: true,
    supervisao: false,
  });
  (LeadService.list as jest.Mock).mockResolvedValue({ leads: [], vendidos: [], meta: {} });
});
afterEach(() => {
  act(() => tree.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('with the new interface off, touches nothing', async () => {
  await launch({ on: false, before: teamInCache });
  const before = mockStore.getState();
  await awayFor(10 * MINUTE);
  for (let id = 100; id <= 100 + CACHE_LIMIT; id += 1) act(() => arrive(id));

  expect(held().conversations).toHaveLength(3 + CACHE_LIMIT + 1);
  expect(mockStore.getState().assignableAgents).toBe(before.assignableAgents);
});

it('empties on launch what the phone had saved', async () => {
  await launch({ before: teamInCache });
  expect(held()).toEqual(EMPTY);
});

it('launched by a push, keeps the conversation it opened as it was', async () => {
  const messages = [{ id: 1 }, { id: 'uuid-1', status: 'progress' }, { id: 'uuid-2', status: 3 }];
  await launch({
    routes: [{ name: 'ChatScreen', params: { conversationId: 20 } }],
    before: () => {
      teamInCache();
      arrive(30);
    },
  });
  expect(held()).toEqual({ conversations: [20], contacts: [1020], agents: ['5'] });

  act(() => tree.unmount());
  let opened: unknown;
  await launch({
    routes: [{ name: 'ChatScreen', params: { conversationId: 30 } }],
    before: () => {
      teamInCache();
      arrive(30, { messages });
      opened = mockStore.getState().conversations.entities[30];
    },
  });
  // The same object: the chat is not drawn again, and nothing it knows of its messages changes.
  expect(mockStore.getState().conversations.entities[30]).toBe(opened);
});

it('on return after more than a minute, keeps only what open screens show', async () => {
  await launch({
    routes: [
      { name: 'Tab' },
      { name: 'ChatScreen', params: { conversationId: 20 } },
      { name: 'ContactDetails', params: { contactId: 1022 } },
      // A link gives the number as text.
      { name: 'ChatScreen', params: { conversationId: '21' as unknown as number } },
    ],
  });
  act(() => {
    teamInCache();
    arrive(23, { inboxId: 7 });
    agentsOf(7);
  });
  await awayFor(MINUTE);
  expect(held().conversations).toEqual([20, 21, 22, 23]);

  await awayFor(MINUTE + 1);
  expect(held()).toEqual({
    conversations: [20, 21],
    contacts: [1020, 1021, 1022],
    agents: ['5', '6'],
  });

  await act(async () => navigation.reset({ routes: [{ name: 'Tab' }] }));
  await awayFor(MINUTE + 1);
  expect(held()).toEqual(EMPTY);
});

it('a clock set back while away counts as a long time', async () => {
  await launch();
  act(teamInCache);
  await awayFor(-MINUTE);
  expect(held()).toEqual(EMPTY);
});

it('keeps the conversation beside the list on a tablet', async () => {
  await launch({ routes: [{ name: 'Tab', params: { pane: 20 } }], before: teamInCache });
  expect(held().conversations).toEqual([20]);

  await act(async () => navigation.setParams({ pane: 21 }));
  act(teamInCache);
  await awayFor(MINUTE + 1);
  expect(held().conversations).toEqual([21]);
});

it('keeps the conversation of a call', async () => {
  await launch({
    before: () => {
      teamInCache();
      mockStore.dispatch(
        addCall({
          callSid: 'call',
          callDirection: 'inbound',
          backend: 'arqos',
          conversationId: 99020,
          conversationDisplayId: 20,
        }),
      );
      mockStore.dispatch(addCall({ callSid: 'up', callDirection: 'inbound', conversationId: 22 }));
    },
  });
  expect(held().conversations).toEqual([20, 22]);
});

describe('a call that rings after the cache was emptied', () => {
  const call: LiveCall = {
    callSid: 'call',
    callDirection: 'inbound',
    backend: 'arqos',
    provider: 'whatsapp',
    accountId: 1,
    conversationDisplayId: 20,
    isActive: false,
    addedAt: 1,
  };
  const list = (...displayIds: number[]) => ({
    leads: displayIds.map(id => ({ display_id: id, pode_abrir: true, em_corrida: false })),
    vendidos: [],
    meta: { gerado_em: '2027-01-01T12:00:00Z' },
  });
  let screen: ReactTestRenderer | undefined;
  const ring = () => {
    act(() => {
      mockStore.dispatch(addCall(call));
      screen = create(
        <IncomingCallActions call={call} onAnswer={jest.fn()} onDecline={jest.fn()} />,
      );
    });
  };
  const red = () =>
    screen!.root.findAll(({ props }) => !!props.onPress && !!props.label)[0].props.label;
  const opens = () => selectCallConversationId(mockStore.getState() as never, call);
  afterEach(() => act(() => screen?.unmount()));

  it('from a lead of the broker: "Recusar", and the conversation opens', async () => {
    (LeadService.list as jest.Mock).mockResolvedValue(list(20));
    await launch();
    act(teamInCache);
    await awayFor(MINUTE + 1);
    expect(held().conversations).toEqual([]);

    ring();
    expect(red()).toBe('Recusar');
    expect(opens()).toBe(20);
  });

  it('before the first list, corrects itself when the list arrives', async () => {
    let answer!: (value: object) => void;
    (LeadService.list as jest.Mock).mockReturnValue(new Promise(done => (answer = done)));
    await launch();
    ring();
    expect(red()).toBe('Passar');
    expect(opens()).toBeUndefined();

    await act(async () => answer(list(20)));
    expect(red()).toBe('Recusar');
    expect(opens()).toBe(20);

    // And when the lead leaves the broker while it rings.
    (LeadService.list as jest.Mock).mockResolvedValue(list(21));
    await act(async () => void (await mockStore.dispatch(fetchLeads() as never)));
    expect(red()).toBe('Passar');
    expect(opens()).toBeUndefined();
  });
});

it('keeps the conversation with a message that is being sent or was not sent', async () => {
  const sent = { id: 1, status: 'sent' };
  // Refused by WhatsApp after it reached the server, which has it.
  const refused = { id: 2, status: 'failed' };
  const arriveAll = () => {
    arrive(20, { messages: [sent, unsent('failed')] });
    arrive(21, { inboxId: 6, messages: [sent, unsent('progress')] });
    arrive(22, { inboxId: 7, messages: [sent, refused] });
    [5, 6, 7].forEach(agentsOf);
  };
  const KEPT = { conversations: [20, 21], contacts: [1020, 1021], agents: ['5', '6'] };
  await launch({ before: arriveAll });
  expect(held()).toEqual(KEPT);

  act(arriveAll);
  const failed = mockStore.getState().conversations.entities[20];
  await awayFor(MINUTE + 1);
  expect(held()).toEqual(KEPT);
  expect(mockStore.getState().conversations.entities[20]).toBe(failed);

  for (let id = 100; id <= 100 + CACHE_LIMIT; id += 1) act(() => arrive(id));
  expect(held().conversations.length).toBeLessThanOrEqual(CACHE_LIMIT);
  expect(held().conversations).toEqual(expect.arrayContaining([20, 21]));
});

it('a message not sent keeps its conversation for one day', async () => {
  await launch({
    before: () => {
      arrive(20, { messages: [unsent('failed', DAY - MINUTE)] });
      arrive(21, { messages: [unsent('progress', DAY - MINUTE)] });
      arrive(22, { messages: [unsent('failed', DAY)] });
      arrive(23, { messages: [unsent('progress', DAY)] });
      arrive(24, { messages: [unsent('failed', 3 * DAY), unsent('failed', MINUTE)] });
    },
  });
  expect(held().conversations).toEqual([20, 21, 24]);

  await awayFor(2 * MINUTE);
  expect(held().conversations).toEqual([24]);
});

describe('another user signs in without a logout', () => {
  const OTHER = { id: 8, account_id: 1 };
  const OTHER_KEY = `${SERVER}|8|1`;
  const signIn = (user: typeof OTHER | null) =>
    act(async () => void mockStore.dispatch({ type: 'test/user', user }));
  const prefersNew = (key: string) => mockStore.dispatch(setPreference({ key, on: true }));
  const mayUse = (key: string) =>
    mockStore.dispatch(
      arqosInterfaceActions.checkAccess.fulfilled({ key, podeUsar: true }, '', undefined),
    );
  const ofTheFirst = () => arrive(20, { messages: [unsent('failed')] });
  const ofTheSecond = () => arrive(21, { messages: [unsent('failed')] });

  it.each([
    ['new', true],
    ['old', false],
  ])('from the %s interface: the messages of the first do not stay', async (_, on) => {
    await launch({
      on,
      before: () => {
        mayUse(OTHER_KEY);
        prefersNew(OTHER_KEY);
        ofTheFirst();
      },
    });
    expect(held().conversations).toEqual([20]);

    await signIn(OTHER);
    expect(held()).toEqual(EMPTY);

    // From then on, the messages not sent are of the second.
    act(ofTheSecond);
    await awayFor(MINUTE + 1);
    expect(held().conversations).toEqual([21]);
  });

  it.each([
    ['new', true],
    ['old', false],
  ])('from the %s interface, and the access arrives later: the same', async (_, on) => {
    await launch({
      on,
      before: () => {
        prefersNew(OTHER_KEY);
        ofTheFirst();
      },
    });
    let answer!: (value: object) => void;
    (ArqosInterfaceService.acesso as jest.Mock).mockReturnValue(
      new Promise(done => (answer = done)),
    );
    await signIn(OTHER);
    await awayFor(MINUTE + 1);
    // Until it arrives this is the old interface, which empties in its own list.
    expect(held().conversations).toEqual([20]);

    await act(async () => answer({ pode_usar: true, supervisao: false }));
    expect(held()).toEqual(EMPTY);

    act(ofTheSecond);
    await awayFor(MINUTE + 1);
    expect(held().conversations).toEqual([21]);
  });

  it('the same user in another account is another owner', async () => {
    await launch({
      before: () => {
        mayUse(`${SERVER}|7|2`);
        prefersNew(`${SERVER}|7|2`);
        ofTheFirst();
      },
    });
    await signIn({ id: 7, account_id: 2 });
    expect(held()).toEqual(EMPTY);
  });

  it('what an open screen shows stays', async () => {
    await launch({
      routes: [{ name: 'Tab' }, { name: 'ChatScreen', params: { conversationId: 22 } }],
      before: () => {
        mayUse(OTHER_KEY);
        prefersNew(OTHER_KEY);
        ofTheFirst();
        arrive(22);
      },
    });
    await signIn(OTHER);
    expect(held().conversations).toEqual([22]);
  });

  it('the user restored when the app starts is not another', async () => {
    await launch({
      before: () => {
        mockStore.dispatch({ type: 'test/user', user: null });
        ofTheFirst();
        arrive(22);
      },
    });
    await signIn({ id: 7, account_id: 1 });
    expect(held().conversations).toEqual([20]);
  });
});

it('empties when the interface is switched on with the app open', async () => {
  await launch({
    on: false,
    routes: [{ name: 'Tab' }, { name: 'ChatScreen', params: { conversationId: 20 } }],
    before: teamInCache,
  });
  expect(held().conversations).toEqual([20, 21, 22]);
  await act(async () => void mockStore.dispatch(setPreference({ key: KEY, on: true })));
  expect(held().conversations).toEqual([20]);
});

it('does not grow without end while the app stays in front', async () => {
  await launch({
    routes: [{ name: 'Tab' }, { name: 'ChatScreen', params: { conversationId: 20 } }],
  });
  act(() => arrive(20));
  for (let id = 100; id < 99 + CACHE_LIMIT; id += 1) act(() => arrive(id));
  expect(held().conversations).toHaveLength(CACHE_LIMIT);
  act(() => arrive(900));
  expect(held()).toEqual({ conversations: [20], contacts: [1020], agents: [] });
});
