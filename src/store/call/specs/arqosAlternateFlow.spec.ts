import type { AppDispatch, RootState } from '@/store';
import { inboxActions } from '@/store/inbox/inboxActions';
import {
  subscribeToCallChoices,
  type CallChoice,
  type CallChoiceBox,
  type CallChoiceRequest,
} from '@/utils/callChoiceEvents';

import { arqosAlternateFlow } from '../arqosAlternateFlow';
import {
  arqosOutboundActions,
  type ArqosAlternateOffered,
  type StartArqosCallParams,
  type StartArqosCallResult,
} from '../arqosOutboundActions';
import type { RequestArqosPermissionResult } from '../arqosPermissionRequest';

jest.mock('@/services/voice/callLogger', () => ({ callLogger: { debug: jest.fn() } }));
jest.mock('@/store/inbox/inboxActions', () => ({ inboxActions: { fetchInboxes: jest.fn() } }));
jest.mock('../arqosOutboundActions', () => ({
  arqosOutboundActions: { start: jest.fn(), requestPermission: jest.fn() },
}));

type Reason = ArqosAlternateOffered['reason'];

const PARAMS: StartArqosCallParams = {
  accountId: 1,
  conversationDisplayId: 42,
  inboxId: 7,
  caller: { name: 'Ana' },
};
const SECONDARY = { ...PARAMS, line: 'secondary' };
const PERMISSION = { accountId: 1, conversationDisplayId: 42, line: 'primary' };

const inbox = (secondary: string | null) => ({
  id: 7,
  callingEnabled: true,
  whatsappCallingConfig: {
    provider: 'meta',
    secondary: secondary && { provider: secondary, enabled: true },
  },
});
const stateWith = (secondary: string | null, user: unknown = { id: 1, account_id: 1 }) =>
  ({
    auth: { user },
    inboxes: { ids: [7], entities: { 7: inbox(secondary) } },
    conversations: { ids: [42], entities: { 42: { id: 42, inboxId: 7 } } },
  }) as unknown as RootState;

let state: RootState;
const getState = () => state;
const dispatch = ((action: unknown) =>
  typeof action === 'function' ? action(dispatch, getState) : action) as AppDispatch;

const startMock = arqosOutboundActions.start as unknown as jest.Mock;
const permissionMock = arqosOutboundActions.requestPermission as unknown as jest.Mock;
const fetchMock = inboxActions.fetchInboxes as unknown as jest.Mock;
// Every request in the order it was dispatched.
let sent: [string, unknown?][];
const answers = <T>(name: string, ...results: (T | Promise<T>)[]) => {
  const queue = [...results];
  return (params: unknown) => () => {
    sent.push([name, params]);
    return { unwrap: async () => queue.shift() };
  };
};
const startAnswers = (...results: (StartArqosCallResult | Promise<StartArqosCallResult>)[]) =>
  startMock.mockImplementation(answers('start', ...results));
const permissionAnswers = (
  ...results: (RequestArqosPermissionResult | Promise<RequestArqosPermissionResult>)[]
) => permissionMock.mockImplementation(answers('permission', ...results));

const offered = (
  reason: Reason = 'permission_required',
  provider: 'meta' | 'wzz' = 'wzz',
): ArqosAlternateOffered => ({
  status: 'alternate_offered',
  reason,
  alternate: { line: 'secondary', provider },
});

// Stands for the host: answers each box from the list; without one, the box stays open.
let boxes: CallChoiceBox[];
let open: CallChoiceRequest | undefined;
let choices: CallChoice[];
let unsubscribe: () => void;

const flush = async () => {
  for (let i = 0; i < 4; i += 1) await new Promise(resolve => setImmediate(resolve));
};
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(onResolve => {
    resolve = onResolve;
  });
  return { promise, resolve };
};
const run = (params = PARAMS) => arqosAlternateFlow.run(dispatch, getState, params);

beforeEach(() => {
  jest.clearAllMocks();
  state = stateWith('wzz');
  sent = [];
  boxes = [];
  choices = [];
  open = undefined;
  startAnswers('ringing');
  permissionAnswers('requested');
  fetchMock.mockImplementation(() => () => {
    sent.push(['inboxes']);
    return Promise.resolve({ type: 'inboxes/fetchInboxes/fulfilled' });
  });
  unsubscribe = subscribeToCallChoices(request => {
    boxes.push(request.box);
    open = request;
    const choice = choices.shift();
    if (choice) request.settle(choice);
  });
});
afterEach(() => unsubscribe());

describe('without an offer', () => {
  it.each(['ringing', 'permission_required', 'forbidden', 'failed', 'busy', 'cancelled'] as const)(
    'does nothing after %s',
    async result => {
      startAnswers(result);
      await run();
      expect(sent).toEqual([['start', PARAMS]]);
      expect(boxes).toEqual([]);
    },
  );

  it('starts within the tap', () => {
    run();
    expect(sent).toEqual([['start', PARAMS]]);
  });

  it('lets each tap reach the placement, which refuses the second itself', async () => {
    const first = deferred<StartArqosCallResult>();
    startAnswers(first.promise, 'busy');
    const running = run();
    await run();
    expect(sent).toHaveLength(2);
    first.resolve('ringing');
    await running;
  });

  it('does not reject when the placement does', async () => {
    startMock.mockImplementation(() => () => ({ unwrap: () => Promise.reject(new Error('bug')) }));
    await expect(run()).resolves.toBeUndefined();
    expect(boxes).toEqual([]);
  });
});

describe('the contact did not allow calls', () => {
  it.each(['wzz', 'meta'] as const)('sends nothing on cancel (%s alternate)', async provider => {
    startAnswers(offered('permission_required', provider));
    choices = ['cancel'];
    await run();
    expect(boxes).toEqual([{ kind: 'permission', alternateProvider: provider }]);
    expect(sent).toEqual([['start', PARAMS]]);
  });

  it.each(['requested', 'failed', 'forbidden', 'busy', 'cancelled'] as const)(
    'asks for the permission once and does not dial when it is %s',
    async result => {
      startAnswers(offered());
      permissionAnswers(result);
      choices = ['ask'];
      await run();
      expect(sent).toEqual([
        ['start', PARAMS],
        ['permission', PERMISSION],
      ]);
    },
  );

  it('dials the primary once when the contact had allowed it already', async () => {
    startAnswers(offered(), 'ringing');
    permissionAnswers('approved');
    choices = ['ask'];
    await run();
    expect(sent).toEqual([
      ['start', PARAMS],
      ['permission', PERMISSION],
      ['start', PARAMS],
    ]);
  });

  it('dials the ZuckZap alternate once, with no other box', async () => {
    startAnswers(offered(), 'ringing');
    choices = ['alternate'];
    await run();
    expect(boxes).toHaveLength(1);
    expect(sent).toEqual([
      ['start', PARAMS],
      ['start', SECONDARY],
    ]);
  });

  it('explains a Meta alternate before it dials it', async () => {
    state = stateWith('meta');
    startAnswers(offered('permission_required', 'meta'), 'permission_required');
    choices = ['alternate', 'continue'];
    await run();
    expect(boxes).toEqual([
      { kind: 'permission', alternateProvider: 'meta' },
      { kind: 'meta_alternate' },
    ]);
    expect(sent).toEqual([
      ['start', PARAMS],
      ['start', SECONDARY],
    ]);
  });

  it('sends nothing when that explanation is cancelled', async () => {
    state = stateWith('meta');
    startAnswers(offered('permission_required', 'meta'));
    choices = ['alternate', 'cancel'];
    await run();
    expect(boxes).toHaveLength(2);
    expect(sent).toEqual([['start', PARAMS]]);
  });
});

describe('the main line failed', () => {
  const REASONS = ['line_disconnected', 'line_token_invalid', 'provider_unreachable'] as const;

  it.each(REASONS)('sends nothing on cancel (%s)', async reason => {
    startAnswers(offered(reason, 'meta'));
    choices = ['cancel'];
    await run();
    expect(boxes).toEqual([{ kind: 'line_failed', reason }]);
    expect(sent).toEqual([['start', PARAMS]]);
  });

  it('dials a ZuckZap alternate at once', async () => {
    startAnswers(offered('line_disconnected'), 'ringing');
    choices = ['alternate'];
    await run();
    expect(boxes).toHaveLength(1);
    expect(sent).toEqual([
      ['start', PARAMS],
      ['start', SECONDARY],
    ]);
  });

  it('explains a Meta alternate first', async () => {
    state = stateWith('meta');
    startAnswers(offered('line_token_invalid', 'meta'), 'ringing');
    choices = ['alternate', 'continue'];
    await run();
    expect(boxes[1]).toEqual({ kind: 'meta_alternate' });
    expect(sent).toEqual([
      ['start', PARAMS],
      ['start', SECONDARY],
    ]);
  });
});

describe('the lines the app knows', () => {
  it.each([
    ['has no alternate yet', null],
    ['has it by another provider', 'meta'],
  ])('loads the inboxes once when the inbox %s', async (_, secondary) => {
    state = stateWith(secondary);
    startAnswers(offered(), 'failed');
    choices = ['alternate'];
    await run();
    expect(sent).toEqual([['start', PARAMS], ['inboxes'], ['start', SECONDARY]]);
  });

  it('finds the inbox by the conversation for a call of the queue', async () => {
    const { inboxId: _, ...queue } = PARAMS;
    startAnswers(offered(), 'ringing');
    choices = ['alternate'];
    await run(queue);
    expect(sent).toEqual([
      ['start', queue],
      ['start', { ...queue, line: 'secondary' }],
    ]);
  });

  it('loads them when it cannot tell which inbox it is', async () => {
    const queue = { accountId: 1, conversationDisplayId: 99 };
    startAnswers(offered(), 'ringing');
    choices = ['alternate'];
    await run(queue);
    expect(sent).toEqual([
      ['start', queue],
      ['inboxes'],
      ['start', { ...queue, line: 'secondary' }],
    ]);
  });

  it('does not load them for a cancelled choice', async () => {
    state = stateWith(null);
    startAnswers(offered());
    choices = ['cancel'];
    await run();
    expect(sent).toEqual([['start', PARAMS]]);
  });
});

describe('taps and sessions', () => {
  it('ignores a tap while a box is open, then takes the next one', async () => {
    startAnswers(offered(), 'ringing');
    const running = run();
    await flush();
    await run();
    expect(boxes).toHaveLength(1);
    expect(sent).toEqual([['start', PARAMS]]);
    open?.settle('cancel');
    await running;
    await run();
    expect(sent).toHaveLength(2);
  });

  it('ignores a tap while the permission is being asked for', async () => {
    const asking = deferred<RequestArqosPermissionResult>();
    startAnswers(offered());
    permissionAnswers(asking.promise);
    choices = ['ask'];
    const running = run();
    await flush();
    await run();
    expect(sent).toHaveLength(2);
    asking.resolve('requested');
    await running;
  });

  it('opens one box when two placements end in an offer', async () => {
    const first = deferred<StartArqosCallResult>();
    const second = deferred<StartArqosCallResult>();
    startAnswers(first.promise, second.promise);
    const running = [run(), run()];
    first.resolve(offered());
    second.resolve(offered());
    await flush();
    expect(boxes).toHaveLength(1);
    open?.settle('cancel');
    await Promise.all(running);
    expect(boxes).toHaveLength(1);
    expect(sent).toHaveLength(2);
  });

  it.each([
    ['logged out', null],
    ['changed the account', { id: 1, account_id: 2 }],
  ])('sends nothing when the user %s before the choice arrives', async (_, user) => {
    startAnswers(offered());
    for (const choice of ['ask', 'alternate'] as const) {
      state = stateWith('wzz');
      sent = [];
      startAnswers(offered());
      const running = run();
      await flush();
      state = stateWith('wzz', user);
      open?.settle(choice);
      await running;
      expect(sent).toEqual([['start', PARAMS]]);
    }
  });

  it('does not dial when the user logged out during the permission request or the loading', async () => {
    startAnswers(offered());
    permissionMock.mockImplementation(() => () => {
      state = stateWith('wzz', null);
      return { unwrap: async () => 'approved' };
    });
    choices = ['ask'];
    await run();
    expect(sent).toEqual([['start', PARAMS]]);

    state = stateWith(null);
    sent = [];
    startAnswers(offered());
    fetchMock.mockImplementation(() => async () => {
      state = stateWith('wzz', null);
    });
    choices = ['alternate'];
    await run();
    expect(sent).toEqual([['start', PARAMS]]);
  });

  it('sends nothing when no host can show the box', async () => {
    unsubscribe();
    startAnswers(offered());
    await run();
    expect(sent).toEqual([['start', PARAMS]]);
  });
});
