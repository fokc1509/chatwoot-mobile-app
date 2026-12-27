import { AppState } from 'react-native';

import { callLogger } from '@/services/voice/callLogger';
import type { AppDispatch, RootState } from '@/store';
import {
  subscribeToCallChoices,
  type CallChoice,
  type CallChoiceBox,
  type CallChoiceRequest,
} from '@/utils/callChoiceEvents';
import { showToast } from '@/utils/toastUtils';

import { arqosAlternateFlow } from '../arqosAlternateFlow';
import {
  arqosOutboundActions,
  type ArqosAlternateOffered,
  type StartArqosCallParams,
  type StartArqosCallResult,
} from '../arqosOutboundActions';
import type { RequestArqosPermissionResult } from '../arqosPermissionRequest';

jest.mock('@/services/voice/callLogger', () => ({ callLogger: { debug: jest.fn() } }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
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
const SECONDARY = { ...PARAMS, line: 'secondary', expectedProvider: 'wzz' };
const META_SECONDARY = { ...SECONDARY, expectedProvider: 'meta' };
const PERMISSION = { accountId: 1, conversationDisplayId: 42, line: 'primary' };

const FREE = { calls: [], placingCall: null, isJoining: false };
const stateWith = (user: unknown = { id: 1, account_id: 1 }, calls: object = FREE) =>
  ({ auth: { user }, calls }) as unknown as RootState;

let state: RootState;
const getState = () => state;
const dispatch = ((action: unknown) =>
  typeof action === 'function' ? action(dispatch, getState) : action) as AppDispatch;

const startMock = arqosOutboundActions.start as unknown as jest.Mock;
const permissionMock = arqosOutboundActions.requestPermission as unknown as jest.Mock;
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
let leads: (string | undefined)[];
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
const GENERIC = { message: 'CONVERSATION.CALLS.ARQOS.OUTBOUND_FAILED' };
const notices = () => (showToast as jest.Mock).mock.calls.map(([notice]) => notice);
const steps = () => (callLogger.debug as jest.Mock).mock.calls;
const run = (params = PARAMS) => arqosAlternateFlow.run(dispatch, getState, params);

beforeEach(() => {
  jest.clearAllMocks();
  state = stateWith();
  AppState.currentState = 'active';
  sent = [];
  boxes = [];
  leads = [];
  choices = [];
  open = undefined;
  startAnswers('ringing');
  permissionAnswers('requested');
  unsubscribe = subscribeToCallChoices(request => {
    boxes.push(request.box);
    leads.push(request.lead);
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
    expect(notices()).toEqual([GENERIC]);
  });
});

describe('the contact did not allow calls', () => {
  it.each(['wzz', 'meta'] as const)('sends nothing on cancel (%s alternate)', async provider => {
    startAnswers(offered('permission_required', provider));
    choices = ['cancel'];
    await run();
    expect(boxes).toEqual([{ kind: 'permission', alternateProvider: provider }]);
    expect(sent).toEqual([['start', PARAMS]]);
    expect(notices()).toEqual([]);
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
    startAnswers(offered('permission_required', 'meta'), 'permission_required');
    choices = ['alternate', 'continue'];
    await run();
    expect(boxes).toEqual([
      { kind: 'permission', alternateProvider: 'meta' },
      { kind: 'meta_alternate' },
    ]);
    expect(sent).toEqual([
      ['start', PARAMS],
      ['start', META_SECONDARY],
    ]);
  });

  it('sends nothing when that explanation is cancelled', async () => {
    startAnswers(offered('permission_required', 'meta'));
    choices = ['alternate', 'cancel'];
    await run();
    expect(boxes).toHaveLength(2);
    expect(sent).toEqual([['start', PARAMS]]);
  });
});

describe('the main line failed', () => {
  const REASONS = [
    'line_disconnected',
    'line_token_invalid',
    'provider_unreachable',
    'provider_error',
  ] as const;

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
    startAnswers(offered('line_token_invalid', 'meta'), 'ringing');
    choices = ['alternate', 'continue'];
    await run();
    expect(boxes[1]).toEqual({ kind: 'meta_alternate' });
    expect(sent).toEqual([
      ['start', PARAMS],
      ['start', META_SECONDARY],
    ]);
  });
});

describe('who the box is about', () => {
  it.each<[string, StartArqosCallParams['caller'], string | undefined]>([
    ['the name', { name: ' Ana ', phone: '+5511999990000' }, 'Ana'],
    ['the phone without a name', { name: null, phone: '+5511999990000' }, '+5511999990000'],
    ['the phone with a blank name', { name: ' ', phone: '+5511999990000' }, '+5511999990000'],
    ['nothing when neither is known', {}, undefined],
    ['nothing without a caller', null, undefined],
  ])('is %s, in both boxes', async (_, caller, lead) => {
    startAnswers(offered('permission_required', 'meta'));
    choices = ['alternate', 'cancel'];
    await run({ ...PARAMS, caller });
    expect(boxes).toHaveLength(2);
    expect(leads).toEqual([lead, lead]);
  });

  it('is told also when the main line failed', async () => {
    startAnswers(offered('line_disconnected'));
    choices = ['cancel'];
    await run();
    expect(leads).toEqual(['Ana']);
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
      state = stateWith();
      sent = [];
      startAnswers(offered());
      const running = run();
      await flush();
      state = stateWith(user);
      open?.settle(choice);
      await running;
      expect(sent).toEqual([['start', PARAMS]]);
    }
  });

  it.each([
    ['logged out', null],
    ['changed the account', { id: 1, account_id: 2 }],
  ])('does not dial when the user %s during the permission request', async (_, user) => {
    startAnswers(offered());
    permissionMock.mockImplementation(() => () => {
      state = stateWith(user);
      return { unwrap: async () => 'approved' };
    });
    choices = ['ask'];
    await run();
    expect(sent).toEqual([['start', PARAMS]]);
  });

  it('asks nothing when the user changed the account before the offer', async () => {
    const placing = deferred<StartArqosCallResult>();
    startAnswers(placing.promise);
    const running = run();
    state = stateWith({ id: 1, account_id: 2 });
    placing.resolve(offered());
    await running;
    expect(boxes).toEqual([]);
    expect(sent).toEqual([['start', PARAMS]]);
  });

  it('asks and tells nothing when a call rings before the offer', async () => {
    const placing = deferred<StartArqosCallResult>();
    startAnswers(placing.promise);
    const running = run();
    state = stateWith({ id: 1, account_id: 1 }, { ...FREE, calls: [{ callSid: 'in' }] });
    placing.resolve(offered());
    await running;
    expect(boxes).toEqual([]);
    expect(notices()).toEqual([]);
    expect(sent).toEqual([['start', PARAMS]]);
  });

  it('only tells that the call failed when no host can show the box', async () => {
    unsubscribe();
    startAnswers(offered());
    await run();
    expect(sent).toEqual([['start', PARAMS]]);
    expect(notices()).toEqual([GENERIC]);
  });

  it('does the same when the box does not appear, be it the first or the second', async () => {
    startAnswers(offered('permission_required', 'meta'), offered('permission_required', 'meta'));
    choices = ['unavailable'];
    await run();
    expect(notices()).toEqual([GENERIC]);
    choices = ['alternate', 'unavailable'];
    await run();
    expect(notices()).toEqual([GENERIC, GENERIC]);
    expect(sent).toEqual([
      ['start', PARAMS],
      ['start', PARAMS],
    ]);
  });

  it('tells that the call failed when the permission request breaks', async () => {
    startAnswers(offered());
    permissionMock.mockImplementation(() => () => ({
      unwrap: () => Promise.reject(new Error('secret')),
    }));
    choices = ['ask'];
    await run();
    expect(notices()).toEqual([GENERIC]);
    expect(JSON.stringify(steps())).not.toContain('secret');
  });

  it('logs each step with the conversation alone', async () => {
    startAnswers(offered());
    permissionAnswers('requested');
    choices = ['ask'];
    await run();
    startAnswers(offered('line_disconnected'));
    choices = ['unavailable'];
    await run();
    expect(steps()).toEqual([
      ['arqos alternate: offered (permission_required, secondary)', 'conversation 42'],
      ['arqos alternate: permission box: ask', 'conversation 42'],
      ['arqos alternate: permission requested', 'conversation 42'],
      ['arqos alternate: offered (line_disconnected, secondary)', 'conversation 42'],
      ['arqos alternate: line_failed box: unavailable', 'conversation 42'],
    ]);
  });

  it('asks for the permission while the box is still open, and only once', async () => {
    const asking = deferred<RequestArqosPermissionResult>();
    startAnswers(offered(), 'ringing');
    permissionAnswers(asking.promise);
    const running = run();
    await flush();
    const working = open?.work?.ask?.();
    expect(sent).toEqual([
      ['start', PARAMS],
      ['permission', PERMISSION],
    ]);
    asking.resolve('approved');
    await working;
    await flush();
    // The box is still on the screen.
    expect(sent).toHaveLength(2);
    open?.settle('ask');
    await running;
    expect(sent).toEqual([
      ['start', PARAMS],
      ['permission', PERMISSION],
      ['start', PARAMS],
    ]);
  });

  it('never dials for a permission that comes after the box was interrupted', async () => {
    const asking = deferred<RequestArqosPermissionResult>();
    startAnswers(offered());
    permissionAnswers(asking.promise);
    const running = run();
    await flush();
    const working = open?.work?.ask?.();
    open?.settle('cancel');
    await running;
    asking.resolve('approved');
    await working;
    await flush();
    expect(sent).toHaveLength(2);
  });

  const user = { id: 1, account_id: 1 };
  const BUSY: [string, () => void][] = [
    ['a call rings', () => (state = stateWith(user, { ...FREE, calls: [{ callSid: 'in' }] }))],
    [
      'a call is active',
      () => (state = stateWith(user, { ...FREE, calls: [{ callSid: 'in', isActive: true }] })),
    ],
    ['a call is being placed', () => (state = stateWith(user, { ...FREE, placingCall: {} }))],
    ['the app is in the background', () => (AppState.currentState = 'background')],
  ];

  const GONE: [string, () => void][] = [
    ...BUSY,
    ['the user logged out', () => (state = stateWith(null))],
    ['the account changed', () => (state = stateWith({ id: 1, account_id: 2 }))],
  ];
  it.each(GONE)('fails in silence when %s', async (_, interrupt) => {
    startAnswers(offered());
    const running = run();
    await flush();
    interrupt();
    open?.settle('unavailable');
    await running;

    state = stateWith();
    AppState.currentState = 'active';
    startMock.mockImplementation(() => () => {
      interrupt();
      return { unwrap: () => Promise.reject(new Error('bug')) };
    });
    await run();
    expect(notices()).toEqual([]);
  });

  it.each(BUSY)('does not dial after the permission request when %s', async (_, interrupt) => {
    startAnswers(offered());
    permissionMock.mockImplementation(() => () => {
      interrupt();
      return { unwrap: async () => 'approved' };
    });
    choices = ['ask'];
    await run();
    expect(sent).toEqual([['start', PARAMS]]);
  });

  it.each(BUSY)('sends nothing for a choice that arrives when %s', async (_, interrupt) => {
    for (const choice of ['ask', 'alternate'] as const) {
      state = stateWith();
      AppState.currentState = 'active';
      sent = [];
      startAnswers(offered());
      const running = run();
      await flush();
      interrupt();
      open?.settle(choice);
      await running;
      expect(sent).toEqual([['start', PARAMS]]);
    }
  });

  it.each(BUSY)('does not dial a confirmed Meta alternate when %s', async (_, interrupt) => {
    startAnswers(offered('permission_required', 'meta'));
    choices = ['alternate'];
    const running = run();
    await flush();
    interrupt();
    open?.settle('continue');
    await running;
    expect(boxes).toHaveLength(2);
    expect(sent).toEqual([['start', PARAMS]]);
  });
});
