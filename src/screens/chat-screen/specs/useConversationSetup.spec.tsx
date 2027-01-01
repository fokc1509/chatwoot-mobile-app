import { combineReducers, configureStore } from '@reduxjs/toolkit';
import React from 'react';
import { ActivityIndicator } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { RefsProvider } from '@/context';
import { apiService } from '@/services/APIService';
import assignableAgentReducer from '@/store/assignable-agent/assignableAgentSlice';
import authReducer, { setAccount } from '@/store/auth/authSlice';
import conversationReducer, {
  clearAllConversations,
  updateConversation,
} from '@/store/conversation/conversationSlice';
import { inboxActions } from '@/store/inbox/inboxActions';
import inboxReducer from '@/store/inbox/inboxSlice';
import { macroActions } from '@/store/macro/macroActions';
import macroReducer from '@/store/macro/macroSlice';
import metaTemplateReducer from '@/store/meta-template/metaTemplateSlice';
import notificationReducer from '@/store/notification/notificationSlice';
import { transformConversation, transformInbox } from '@/utils/camelCaseKeys';

import ChatScreen from '../ChatScreen';
import { PaneErrorState } from '../PaneErrorState';
import { useConversationFetch, useConversationSetup } from '../useConversationSetup';

// Real store, actions and services: what is checked is what reaches the server, and in which
// order. The pieces of the screen only record when they are mounted and drawn.
jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn(), post: jest.fn() } }));

const mockLog: string[] = [];
const mockDrawn: string[] = [];
// A declaration, so that the mocks below find it already defined.
function mockPiece(name: string) {
  const Piece = (props: { conversationId?: number }) => {
    const { useEffect } = jest.requireActual<typeof React>('react');
    mockDrawn.push(name);
    useEffect(() => {
      mockLog.push(`+ ${name}${props.conversationId ? ` ${props.conversationId}` : ''}`);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return null;
  };
  return Piece;
}
jest.mock('../components', () => ({
  ChatHeaderContainer: mockPiece('header'),
  MessagesListContainer: mockPiece('messages'),
  ReplyBoxContainer: mockPiece('reply box'),
}));
jest.mock('../components/macros/MacrosList', () => ({ MacrosList: mockPiece('macros') }));
jest.mock('../components/whatsapp-templates', () => ({
  WhatsAppTemplatesList: mockPiece('upstream templates'),
}));
jest.mock('../components/attendance/ApprovalBanner', () => ({
  ApprovalBanner: mockPiece('approval banner'),
}));
jest.mock('../conversation-actions', () => ({ ConversationActions: mockPiece('actions') }));
jest.mock('@/navigation/tabs/ActionBottomSheet', () => ({
  __esModule: true,
  default: mockPiece('action sheet'),
}));
jest.mock('@/navigation/tabs/SideToolbarSlot', () => ({ SideToolbarSlot: () => null }));
jest.mock('../PaneErrorState', () => ({ PaneErrorState: () => null }));
jest.mock('@/components-next', () => ({ Button: 'Button' }));
jest.mock('@/svg-icons', () => ({ ErrorIcon: 'ErrorIcon' }));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
jest.mock('@/utils', () => ({
  IOS_DESIGN: true,
  useIsSplitLayout: () => false,
  useSideTabBarLayout: () => null,
}));
jest.mock('@/navigation/split/splitHandoff', () => ({}));
jest.mock('@/navigation/split/SplitViewContext', () => ({
  useIsInDetailPane: () => false,
  useSplitView: () => null,
}));
const mockNavigation = { dispatch: jest.fn(), canGoBack: () => true, isFocused: () => true };
jest.mock('@react-navigation/native', () => ({
  StackActions: {},
  useNavigation: () => mockNavigation,
}));
jest.mock('react-native-pager-view', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: View };
});
jest.mock('react-native-gesture-handler', () => {
  const pan = { activeOffsetX: () => pan, failOffsetY: () => pan, onEnd: () => pan };
  return {
    Gesture: { Pan: () => pan },
    GestureDetector: ({ children }: { children: unknown }) => children,
  };
});
jest.mock('react-native-reanimated', () => {
  const { Text, View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { Text, View },
    runOnJS: (callback: unknown) => callback,
    useSharedValue: (value: unknown) => ({ value }),
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View };
});

type Params = { conversationId: number; primaryActorId?: number; primaryActorType?: string };

type Subject = (props: { params: Params }) => React.ReactNode;

const Screen: Subject = ({ params }) => {
  const props = { route: { params }, navigation: {} };
  return <ChatScreen {...(props as unknown as React.ComponentProps<typeof ChatScreen>)} />;
};

/** The hooks without the screen, in the arrangement they ask for. */
const Setup = ({ conversationId }: { conversationId: number }) => {
  useConversationSetup(conversationId);
  return null;
};
const Hooks: Subject = ({ params }) => {
  const { conversation, error, fetching, retry } = useConversationFetch(params);
  const accountId = mockStore.getState().auth.user?.account_id;
  const { conversationId } = params;
  if (conversation) {
    return <Setup key={`${accountId}-${conversationId}`} conversationId={conversationId} />;
  }
  if (fetching) return <ActivityIndicator />;
  return error ? <PaneErrorState title={error} onRetry={retry} onClose={jest.fn()} /> : null;
};
let Opened: Subject;

const TEMPLATES_ON = { meta_inbox_config: { enabled: true } };
const conversation = (id: number, inboxId = 5) => ({
  id,
  inbox_id: inboxId,
  status: 'open',
  meta: { sender: { id: 1, name: 'Lead' } },
  messages: [],
});
const inbox = (id: number, extra: object = {}) => ({ id, name: `Inbox ${id}`, ...extra });

const reducer = combineReducers({
  auth: authReducer,
  conversations: conversationReducer,
  inboxes: inboxReducer,
  assignableAgents: assignableAgentReducer,
  macros: macroReducer,
  notifications: notificationReducer,
  metaTemplates: metaTemplateReducer,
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
const createStore = (conversations: object[], inboxes: object[]) => {
  const initial = reducer(undefined, { type: 'init' });
  const byId = (rows: { id: number }[]) => ({
    ids: rows.map(({ id }) => id),
    entities: Object.fromEntries(rows.map(row => [row.id, row])),
  });
  return configureStore({
    reducer,
    preloadedState: {
      ...initial,
      auth: { ...initial.auth, user: { id: 7, account_id: 1 } },
      conversations: {
        ...initial.conversations,
        ...byId(conversations.map(transformConversation)),
      },
      inboxes: { ...initial.inboxes, ...byId(inboxes.map(transformInbox)) },
    } as unknown as ReturnType<typeof reducer>,
  });
};

/** What happened since the last time this was called: requests and, with "+", pieces mounted. */
const happened = () => mockLog.splice(0);
const sent = () => happened().filter(entry => !entry.startsWith('+'));
/** What the server answers, by address; without an answer the request fails. */
let answers: Record<string, unknown>;

let tree: ReactTestRenderer;
const element = (params: Params) => (
  <RefsProvider>
    <Opened params={params} />
  </RefsProvider>
);
const open = async (
  params: Params,
  { conversations = [conversation(20)], inboxes = [inbox(5)] as object[] } = {},
) => {
  mockStore = createStore(conversations, inboxes);
  await act(async () => {
    tree = create(element(params));
  });
};
const reopen = (params: Params) => act(async () => tree.update(element(params)));
const dispatch = (action: Parameters<typeof mockStore.dispatch>[0]) =>
  act(async () => void mockStore.dispatch(action));
const loading = () => tree.root.findAllByType(ActivityIndicator).length > 0;
const failure = () => tree.root.findAllByType(PaneErrorState)[0]?.props;

beforeEach(() => {
  mockLog.splice(0);
  answers = {
    assignable_agents: { payload: [] },
    macros: { payload: [] },
    inboxes: { payload: [] },
    'inboxes/5/meta_templates': [],
    'inboxes/6/meta_templates': [],
  };
  (apiService.get as jest.Mock).mockImplementation(
    async (url: string, config?: { params?: object }) => {
      mockLog.push(config?.params ? `${url} ${JSON.stringify(config.params)}` : url);
      if (!(url in answers)) throw new Error('offline');
      return { data: await answers[url] };
    },
  );
  (apiService.post as jest.Mock).mockImplementation(async (url: string, body: object) => {
    mockLog.push(`POST ${url} ${JSON.stringify(body)}`);
    return { data: {} };
  });
});
afterEach(() => act(() => tree.unmount()));

const AGENTS_OF_5 = 'assignable_agents {"inbox_ids[]":[5]}';
const AGENTS_OF_6 = 'assignable_agents {"inbox_ids[]":[6]}';
const TEMPLATES_OF_5 = 'inboxes/5/meta_templates';
const TEMPLATES_OF_6 = 'inboxes/6/meta_templates';
const READ = (id: number) =>
  `POST notifications/read_all {"primary_actor_id":${id},"primary_actor_type":"Conversation"}`;
const PUSH = { conversationId: 20, primaryActorId: 900, primaryActorType: 'Conversation' };
const update = (row: object) => dispatch(updateConversation(transformConversation(row)));

describe.each<[string, Subject]>([
  ['the screen', Screen],
  ['the hooks', Hooks],
])('%s', (_, subject) => {
  beforeEach(() => {
    Opened = subject;
  });

  describe('a loaded conversation', () => {
    it('asks for agents, templates and macros, and marks the notification as read', async () => {
      await open(PUSH, { inboxes: [inbox(5, TEMPLATES_ON)] });
      expect(sent()).toEqual([AGENTS_OF_5, TEMPLATES_OF_5, 'macros', READ(900)]);
    });

    it('asks for no templates without the feature, and marks nothing outside a push', async () => {
      await open({ conversationId: 20 });
      expect(sent()).toEqual([AGENTS_OF_5, 'macros']);
    });

    it('asks for nothing more when the conversation is updated', async () => {
      await open(PUSH);
      sent();
      await update({ ...conversation(20), status: 'pending' });
      expect(sent()).toEqual([]);
    });

    it('asks again for what depends on the inbox when the conversation moves to another', async () => {
      await open(PUSH, { inboxes: [inbox(5), inbox(6, TEMPLATES_ON)] });
      sent();
      await update(conversation(20, 6));
      expect(sent()).toEqual([AGENTS_OF_6, TEMPLATES_OF_6]);
    });

    it('follows a push that reuses the screen, without asking for the macros again', async () => {
      await open(PUSH, { conversations: [conversation(20), conversation(21, 6)] });
      sent();
      answers.inboxes = { payload: [inbox(5), inbox(6)] };
      await reopen({ ...PUSH, conversationId: 21, primaryActorId: 901 });
      expect(sent()).toEqual([AGENTS_OF_6, 'inboxes', READ(901)]);
    });
  });

  describe('a missing conversation', () => {
    it('asks for it and, once it arrives, for what depends on its inbox', async () => {
      let arrive!: (row: object) => void;
      answers['conversations/20'] = new Promise(resolve => (arrive = resolve));
      await open(PUSH, { conversations: [], inboxes: [inbox(5, TEMPLATES_ON)] });
      expect(sent()).toEqual(['conversations/20', 'macros', READ(900)]);
      expect(loading()).toBe(true);

      await act(async () => arrive(conversation(20)));
      expect(sent()).toEqual([AGENTS_OF_5, TEMPLATES_OF_5]);
      expect(loading()).toBe(false);
    });

    it('shows the failure, and trying again asks only for the conversation', async () => {
      await open(PUSH, { conversations: [] });
      sent();
      expect(failure().title).toBe('Unable to load conversation');

      answers['conversations/20'] = conversation(20);
      await act(async () => failure().onRetry());
      expect(sent()).toEqual(['conversations/20', AGENTS_OF_5]);
      expect(failure()).toBeUndefined();
    });

    it('is not asked for when only the list of conversations is cleared', async () => {
      await open({ conversationId: 20 });
      sent();
      await dispatch(clearAllConversations());
      expect(sent()).toEqual([]);
    });

    it('asks for the conversation of a push that reuses the screen', async () => {
      await open({ conversationId: 20 });
      sent();
      await reopen({ conversationId: 21 });
      expect(sent()).toEqual(['conversations/21']);
    });
  });

  describe('a missing inbox', () => {
    it('is asked for once, even when the answer does not bring it', async () => {
      await open({ conversationId: 20 }, { inboxes: [] });
      expect(sent()).toEqual([AGENTS_OF_5, 'inboxes', 'macros']);

      await update({ ...conversation(20), status: 'pending' });
      expect(sent()).toEqual([]);
    });

    it('is not asked for again when a later list no longer brings it', async () => {
      answers.inboxes = { payload: [inbox(5)] };
      await open({ conversationId: 20 }, { inboxes: [] });
      sent();
      await dispatch(inboxActions.fetchInboxes.fulfilled({ payload: [] }, ''));
      expect(sent()).toEqual([]);
    });

    it('brings its templates when it arrives', async () => {
      answers.inboxes = { payload: [inbox(5, TEMPLATES_ON)] };
      await open({ conversationId: 20 }, { inboxes: [] });
      expect(sent()).toEqual([AGENTS_OF_5, 'inboxes', 'macros', TEMPLATES_OF_5]);
    });

    it('is asked for again when the conversation moves to another missing one', async () => {
      await open({ conversationId: 20 }, { inboxes: [] });
      sent();
      await update(conversation(20, 6));
      expect(sent()).toEqual([AGENTS_OF_6, 'inboxes']);
    });
  });

  describe('an account change', () => {
    it('asks again for the conversation, its inbox and the macros, not for the read mark', async () => {
      await open(PUSH, { inboxes: [] });
      sent();
      answers['conversations/20'] = conversation(20);
      // The order of `switchAccount`.
      await act(async () => {
        mockStore.dispatch(clearAllConversations());
        mockStore.dispatch(setAccount(2));
      });
      expect(sent()).toEqual(['conversations/20', 'macros', AGENTS_OF_5, 'inboxes']);
    });

    it('asks again for agents, inbox and macros when the conversation is still loaded', async () => {
      await open(PUSH, { inboxes: [] });
      sent();
      await dispatch(setAccount(2));
      expect(sent()).toEqual([AGENTS_OF_5, 'inboxes', 'macros']);
    });
  });
});

describe('the pieces of the screen', () => {
  beforeEach(() => {
    Opened = Screen;
  });

  const COMMERCIAL = { automacoes_comerciais: { enabled: true, botoes: { enabled: true } } };
  const drawnSince = async (change: () => Promise<void>) => {
    mockDrawn.splice(0);
    await change();
    return mockDrawn.filter(name => name === 'messages').length;
  };

  it('are mounted in the same order, before the requests', async () => {
    await open(PUSH, { inboxes: [inbox(5, COMMERCIAL)] });
    expect(happened()).toEqual([
      '+ header',
      '+ approval banner 20',
      '+ messages',
      '+ reply box',
      '+ macros 20',
      '+ actions',
      AGENTS_OF_5,
      '+ action sheet',
      'macros',
      READ(900),
    ]);
  });

  it('are mounted again for another conversation or account, except the action sheet', async () => {
    await open({ conversationId: 20 }, { conversations: [conversation(20), conversation(21)] });
    const again = (id: number) => ['+ header', '+ messages', '+ reply box', `+ macros ${id}`];
    happened();
    await reopen({ conversationId: 21 });
    expect(happened()).toEqual([...again(21), '+ actions', AGENTS_OF_5]);
    await dispatch(setAccount(2));
    expect(happened()).toEqual([...again(21), '+ actions', AGENTS_OF_5, 'macros']);
  });

  it('draw the messages once per change of the conversation or of its inbox', async () => {
    await open({ conversationId: 20 });
    const inboxes = (row: object) =>
      dispatch(inboxActions.fetchInboxes.fulfilled({ payload: [transformInbox(row)] }, ''));
    expect(await drawnSince(() => update({ ...conversation(20), status: 'pending' }))).toBe(1);
    expect(await drawnSince(() => inboxes(inbox(5, COMMERCIAL)))).toBe(1);
    expect(
      await drawnSince(() => dispatch(macroActions.fetchMacros.fulfilled({ payload: [] }, ''))),
    ).toBe(0);
  });
});
