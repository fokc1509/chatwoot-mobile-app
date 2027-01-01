import NetInfo from '@react-native-community/netinfo';
import type { MediaStream, RTCPeerConnection } from 'react-native-webrtc';

import { apiService as api } from '@/services/APIService';
import { ArqosCallService } from '@/services/voice/arqos/arqosCallService';
import type { ArqosIncomingEvent, CallLine } from '@/services/voice/arqos/arqosCallTypes';
import { attachCallSessionCore } from '@/services/voice/callSessionCore';
import { trackJoin } from '@/services/voice/pendingJoins';
import type { AppDispatch } from '@/store';
import { store } from '@/store';
import { inboxActions } from '@/store/inbox/inboxActions';
import {
  subscribeToCallChoices,
  type CallChoice,
  type CallChoiceBox,
} from '@/utils/callChoiceEvents';
import { showToast as toast } from '@/utils/toastUtils';

import { arqosAlternateFlow } from '../arqosAlternateFlow';
import { arqosCallHandlers } from '../arqosCallHandlers';
import { selectArqosCallPermission } from '../arqosPermissionSlice';
import { selectIsReconnecting } from '../arqosReconnectSlice';
import { callActions } from '../callActions';

// From the tap to an active call or a notice, with everything real but the server, WebRTC and the
// screen: each test names every request, in order, and nothing else may be sent.
jest.mock('@/store', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { configureStore, combineReducers } = require('@reduxjs/toolkit');
  const calls = require('@/store/call/callSlice').default;
  const arqosReconnect = require('@/store/call/arqosReconnectSlice').default;
  const arqosPermissions = require('@/store/call/arqosPermissionSlice').default;
  const arqosConverters = require('@/store/call/arqosConverterSlice').default;
  const inboxes = require('@/store/inbox/inboxSlice').default;
  /* eslint-enable @typescript-eslint/no-require-imports */
  const signedIn = { user: { id: 1, account_id: 3, accounts: [] } };
  const appReducer = combineReducers({
    calls,
    arqosReconnect,
    arqosPermissions,
    arqosConverters,
    inboxes,
    conversations: (state: object = { ids: [], entities: {} }) => state,
    auth: (state: object = signedIn) => state,
  });
  return {
    store: configureStore({
      reducer: (state: object | undefined, action: { type: string }) =>
        appReducer(action.type === 'test/reset' ? undefined : state, action),
    }),
  };
});
jest.mock('react-native-webrtc');
jest.mock('react-native-incall-manager', () => ({
  default: { setForceSpeakerphoneOn: jest.fn(), start: jest.fn(), stop: jest.fn() },
}));
jest.mock('react-native-device-info', () => ({ isEmulatorSync: () => false }));
let mockUuids = 0;
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => `offer-${++mockUuids}`) }));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/utils/subscriptionDeviceId', () => ({
  getSubscriptionDeviceId: jest.fn(async () => 'app:this-phone'),
}));
jest.mock('@/services/voice/callerInfo', () => ({
  selectCallerInfo: () => ({ name: 'Ana', phone: '', inboxName: '', avatar: '' }),
}));
jest.mock('@/services/voice/callLogger', () => ({
  callLogger: { debug: jest.fn(), reportFailure: jest.fn() },
}));
jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn(), post: jest.fn() } }));
jest.mock('../../../../modules/chatwoot-calls/src/ChatwootCallsModule', () => ({
  __esModule: true,
  default: {
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    getPendingCalls: jest.fn(() => []),
    callKitEndCall: jest.fn(),
    reportCallState: jest.fn(),
    takePendingCallAction: jest.fn(() => null),
    twilioDisconnect: jest.fn(),
  },
}));

type Provider = 'meta' | 'wzz';
type Request = [method: 'GET' | 'POST', path: string, body?: unknown];
type Reply = { status: number; data: unknown };

const DEVICE = 'app:this-phone';
const TARGET = { accountId: 3, conversationDisplayId: 42, inboxId: 7 };
const CONVERSATION = 'conversations/42';
const CONNECT = `${CONVERSATION}/whatsapp_calls/connect`;
const REQUEST_PERMISSION = `${CONVERSATION}/whatsapp_calls/request_permission`;
const INBOX = 'inboxes/7/whatsapp_calls';
const ICE_SERVERS = [{ urls: 'turn:turn.test', username: 'u', credential: 'c' }];
const text = (key: string) => `CONVERSATION.CALLS.ARQOS.${key}`;

const webrtc = jest.requireMock<typeof import('react-native-webrtc')>('react-native-webrtc');
const get = api.get as jest.Mock;
const post = api.post as jest.Mock;
const showToast = toast as jest.MockedFunction<typeof toast>;
const run = store.dispatch as AppDispatch;

// The SDP of this device's nth connection.
const sdp = (index: number) =>
  `v=0 local ${index}\r\na=candidate:3 1 udp 1 203.0.113.1 5 typ relay`;

class FakeConnection {
  iceGatheringState = 'gathering';
  connectionState = 'new';
  localDescription: { type: string; sdp: string } | null = null;
  onicegatheringstatechange: (() => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  isOpen = true;
  addTrack = jest.fn();
  setRemoteDescription = jest.fn(async () => {});

  constructor(readonly index: number) {}

  close() {
    this.isOpen = false;
  }

  async createOffer() {
    return { type: 'offer', sdp: sdp(this.index) };
  }

  async setLocalDescription(description: { type: string; sdp: string }) {
    this.localDescription = description;
    this.iceGatheringState = 'complete';
    this.onicegatheringstatechange?.();
  }

  change(state: string) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }
}

let connections: FakeConnection[];
let track: { enabled: boolean; stop: jest.Mock };
let network: (state: object) => void;
let requests: Request[];
let accounts: unknown[];
// What the server answers to each POST of the test, in order.
let replies: Reply[];
let boxes: CallChoiceBox[];
let choices: CallChoice[];
let cleanUps: (() => void)[];
let calls = 0;
let sid = '';

const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const last = () => connections[connections.length - 1];
const open = () => connections.filter(({ isOpen }) => isOpen).length;
const state = () => store.getState();
const notices = () => showToast.mock.calls.map(([{ message }]) => message);
const permission = (line?: CallLine) => selectArqosCallPermission(state(), 3, 42, line);

/** The inbox as the server sends it; without `secondary`, one of a server that has no such field. */
const loadInbox = async (primary: Provider, secondary?: Provider | null, offerAlternate = true) => {
  const config = {
    provider: primary,
    enabled: true,
    ...(secondary === undefined
      ? {}
      : {
          rtc_bridge: primary === 'wzz',
          offer_alternate: offerAlternate,
          secondary: secondary && {
            provider: secondary,
            enabled: true,
            rtc_bridge: secondary === 'wzz',
          },
        }),
  };
  const inbox = { id: 7, name: 'Vendas', calling_enabled: true, whatsapp_calling_config: config };
  get.mockResolvedValueOnce({ status: 200, data: { payload: [inbox] } });
  await run(inboxActions.fetchInboxes());
  get.mockClear();
};

const placed = (line: CallLine, provider: Provider): Reply => ({
  status: 200,
  data: { call_id: sid, conversation_id: 42, inbox_id: 7, line, provider, pickup_event: true },
});
const permissionRequired = (
  alternate: Provider | null,
  { line = 'primary' as CallLine, sent = !alternate } = {},
): Reply => ({
  status: 202,
  data: {
    permission_required: true,
    permission_requested: sent,
    code: 'permission_required',
    line,
    provider: 'meta',
    conversation_id: 42,
    inbox_id: 7,
    alternate: alternate && { line: 'secondary', provider: alternate },
  },
});
const refused = (code: string, alternate: Provider | null, line: CallLine = 'primary'): Reply => ({
  status: 422,
  data: {
    error: 'Texto do servidor.',
    code,
    dialed: false,
    line,
    alternate: alternate && { line: 'secondary', provider: alternate },
  },
});

const connectMeta = (line: CallLine, index: number): Request => [
  'POST',
  CONNECT,
  { line, supports_alternate: true, sdp: sdp(index), device_id: DEVICE },
];
const connectWzz = (line: CallLine): Request => [
  'POST',
  CONNECT,
  { line, supports_alternate: true, device_id: DEVICE },
];
const rtcConfig = (line?: 'secondary'): Request =>
  line ? ['GET', `${INBOX}/rtc_config`, { line }] : ['GET', `${INBOX}/rtc_config`];
const rtcOffer = (index: number): Request => [
  'POST',
  `${INBOX}/rtc_offer`,
  { call_id: sid, sdp: sdp(index), device_id: DEVICE, offer_id: expect.any(String) },
];
const action = (name: 'accept' | 'terminate'): Request => [
  'POST',
  `${INBOX}/${name}`,
  { call_id: sid, device_id: DEVICE },
];
const status = (): Request => ['GET', `${INBOX}/status`, { call_id: sid }];
const readConversation: Request = ['GET', CONVERSATION];

/** One tap on the call button, answered by `replies` and `choices`. */
const tap = async () => {
  const flow = run((dispatch, getState) => arqosAlternateFlow.run(dispatch, getState, TARGET));
  await advance(0);
  await flow;
};

/** The contact picks up the call that rings, whose audio connects first with the converter. */
const pickUp = async (provider: Provider) => {
  expect(state().calls.calls).toEqual([
    expect.objectContaining({ callSid: sid, isActive: false, callDirection: 'outbound' }),
  ]);
  const event = { call_id: sid, account_id: 3, conversation_id: 42 };
  if (provider === 'meta') {
    arqosCallHandlers.answer(store, { ...event, sdp: 'v=0 answer' });
    await advance(0);
  }
  expect(last().setRemoteDescription).toHaveBeenCalledTimes(1);
  last().change('connected');
  await advance(0);
  expect(state().calls.calls[0].isActive).toBe(false);
  arqosCallHandlers.accepted(store, event);
  await advance(0);
};

/** The converter is asked for again, as when the credentials expired during the call. */
const changeNetwork = async () => {
  ArqosCallService.resetRtcConfig();
  network({ type: 'cellular', isConnected: true });
  await advance(100);
  expect(selectIsReconnecting(state(), sid)).toBe(true);
  last().change('connected');
  await advance(0);
  expect(selectIsReconnecting(state(), sid)).toBe(false);
};

/** The call is on through that line; a minute later nothing more was sent. Then the user ends it. */
const expectActive = async (line: CallLine, provider: Provider, sent: Request[]) => {
  await advance(60_000);
  const [call, ...others] = state().calls.calls;
  expect(others).toEqual([]);
  expect(call).toMatchObject({ callSid: sid, isActive: true, inboxId: 7 });
  expect(call.line ?? 'primary').toBe(line);
  expect(call.media).toBe(provider === 'wzz' ? 'wzz' : undefined);
  expect(open()).toBe(1);
  expect(notices()).toEqual([]);
  expect(requests).toEqual(sent);
  await run(callActions.endCall());
  await expectNoCall([...sent, action('terminate')]);
};

/** Nothing is left of the call, and nothing else is sent afterwards. */
const expectNoCall = async (sent: Request[], notice?: string) => {
  await advance(60_000);
  expect(requests).toEqual(sent);
  expect(replies).toEqual([]);
  expect(choices).toEqual([]);
  expect(notices()).toEqual(notice ? [notice] : []);
  expect(state().calls).toMatchObject({ calls: [], placingCall: null, localCallSid: null });
  expect(open()).toBe(0);
};

const PERMISSION_BOX = (alternateProvider: Provider): CallChoiceBox => ({
  kind: 'permission',
  alternateProvider,
});
const META_BOX: CallChoiceBox = { kind: 'meta_alternate' };

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  connections = [];
  requests = [];
  accounts = [];
  replies = [];
  boxes = [];
  choices = [];
  calls += 1;
  sid = `call.${calls}`;
  track = { enabled: true, stop: jest.fn() };
  jest.spyOn(webrtc, 'RTCPeerConnection').mockImplementation(() => {
    const pc = new FakeConnection(connections.length + 1);
    connections.push(pc);
    return pc as unknown as RTCPeerConnection;
  });
  jest.spyOn(webrtc.mediaDevices, 'getUserMedia').mockImplementation(
    async () =>
      ({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      }) as unknown as MediaStream,
  );
  (NetInfo.addEventListener as jest.Mock).mockReset().mockImplementation(listener => {
    network = listener;
    listener({ type: 'wifi', isConnected: true });
    return () => {
      network = () => {};
    };
  });

  get.mockReset().mockImplementation(async (path, { params, accountId } = {}) => {
    requests.push(params ? ['GET', path, params] : ['GET', path]);
    accounts.push(accountId);
    if (path === `${INBOX}/rtc_config`) {
      // Without an expiry, the app asks again each time.
      const expires_at = Math.floor(Date.now() / 1000) + 3600;
      return { status: 200, data: { enabled: true, ice_servers: ICE_SERVERS, expires_at } };
    }
    if (path === `${INBOX}/status`) return { status: 200, data: { state: 'ringing' } };
    if (path === CONVERSATION) {
      const call = { call_sid: sid, call_direction: 'outbound', call_status: 'ringing' };
      return { status: 200, data: { inbox_id: 7, additional_attributes: call } };
    }
    throw new Error(`Unexpected GET ${path}`);
  });
  post.mockReset().mockImplementation(async (path, body, { accountId }) => {
    requests.push(['POST', path, body]);
    accounts.push(accountId);
    if (path === `${INBOX}/rtc_offer`) {
      return { status: 200, data: { sdp: 'v=0 answer', offer_id: body.offer_id } };
    }
    if (path === `${INBOX}/accept`) return { status: 200, data: { rtc: 'active' } };
    if (path === `${INBOX}/terminate`) return { status: 200, data: {} };
    const reply = replies.shift();
    if (!reply) throw new Error(`Unexpected POST ${path}`);
    if (reply.status >= 400) throw Object.assign(new Error('refused'), { response: reply });
    return reply;
  });

  run({ type: 'test/reset' });
  ArqosCallService.resetRtcConfig();
  cleanUps = [
    attachCallSessionCore(),
    subscribeToCallChoices(({ box, settle }) => {
      boxes.push(box);
      settle(choices.shift() ?? 'cancel');
    }),
  ];
});

afterEach(async () => {
  await run(callActions.endLocalCalls());
  cleanUps.forEach(cleanUp => cleanUp());
  jest.restoreAllMocks();
  jest.useRealTimers();
  // Each names the account of the call, which may no longer be the selected one.
  expect(accounts.filter(account => account !== 3)).toEqual([]);
});

describe('Meta with a ZuckZap alternate', () => {
  beforeEach(() => loadInbox('meta', 'wzz'));

  it('calls by the alternate, whose converter it asks for', async () => {
    replies = [permissionRequired('wzz'), placed('secondary', 'wzz')];
    choices = ['alternate'];
    await tap();
    expect(boxes).toEqual([PERMISSION_BOX('wzz')]);
    await pickUp('wzz');
    await expectActive('secondary', 'wzz', [
      connectMeta('primary', 1),
      rtcConfig('secondary'),
      connectWzz('secondary'),
      rtcOffer(2),
      status(),
    ]);
    expect(permission()).toBeUndefined();
  });

  it('goes on after a change of network, still by the alternate', async () => {
    replies = [permissionRequired('wzz'), placed('secondary', 'wzz')];
    choices = ['alternate'];
    await tap();
    await pickUp('wzz');
    await changeNetwork();
    await expectActive('secondary', 'wzz', [
      connectMeta('primary', 1),
      rtcConfig('secondary'),
      connectWzz('secondary'),
      rtcOffer(2),
      status(),
      rtcConfig('secondary'),
      rtcOffer(3),
    ]);
  });

  it('only sends the request for permission when the user chooses it', async () => {
    replies = [
      permissionRequired('wzz'),
      {
        status: 200,
        data: { permission_requested: true, line: 'primary', permission_status: 'requested' },
      },
    ];
    choices = ['ask'];
    await tap();
    expect(permission()).toBe('waiting');
    expect(permission('secondary')).toBeUndefined();
    await expectNoCall(
      [connectMeta('primary', 1), ['POST', REQUEST_PERMISSION, { line: 'primary' }]],
      text('PERMISSION_REQUESTED'),
    );
  });

  it('calls by the primary when the contact had allowed it meanwhile', async () => {
    replies = [
      permissionRequired('wzz'),
      {
        status: 200,
        data: { permission_requested: true, line: 'primary', permission_status: 'approved' },
      },
      placed('primary', 'meta'),
    ];
    choices = ['ask'];
    await tap();
    await pickUp('meta');
    expect(boxes).toHaveLength(1);
    await expectActive('primary', 'meta', [
      connectMeta('primary', 1),
      ['POST', REQUEST_PERMISSION, { line: 'primary' }],
      connectMeta('primary', 2),
      readConversation,
    ]);
  });

  it('sends nothing more when the box is closed', async () => {
    replies = [permissionRequired('wzz')];
    choices = ['cancel'];
    await tap();
    expect(permission()).toBeUndefined();
    await expectNoCall([connectMeta('primary', 1)]);
  });

  it.each([
    ['a provider', { line: 'secondary', provider: 'other' }],
    ['a line', { line: 'tertiary', provider: 'wzz' }],
  ])('neither asks nor waits when the offer has %s it does not know', async (_, alternate) => {
    const { status: code, data } = permissionRequired('wzz');
    // Even from a server that leaves out whether the request was sent.
    const { permission_requested: _sent, ...rest } = data as Record<string, unknown>;
    replies = [{ status: code, data: { ...rest, alternate } }];
    await tap();
    expect(boxes).toEqual([]);
    expect(permission()).toBeUndefined();
    await expectNoCall([connectMeta('primary', 1)], text('PERMISSION_REQUEST_FAILED'));
  });

  it('calls by the primary, without a box, a contact who allowed it', async () => {
    replies = [placed('primary', 'meta')];
    await tap();
    await pickUp('meta');
    expect(boxes).toEqual([]);
    await expectActive('primary', 'meta', [connectMeta('primary', 1), readConversation]);
  });

  it('ends a call that the server placed by the primary, ignoring the line', async () => {
    replies = [permissionRequired('wzz'), placed('primary', 'meta')];
    choices = ['alternate'];
    await tap();
    await expectNoCall(
      [
        connectMeta('primary', 1),
        rtcConfig('secondary'),
        connectWzz('secondary'),
        action('terminate'),
      ],
      text('OUTBOUND_FAILED'),
    );
  });
});

describe('Meta that fails for a reason other than the permission', () => {
  const FAILED_BOX = { kind: 'line_failed', reason: 'provider_error' };

  it('calls once by a ZuckZap alternate', async () => {
    await loadInbox('meta', 'wzz');
    replies = [refused('provider_error', 'wzz'), placed('secondary', 'wzz')];
    choices = ['alternate'];
    await tap();
    expect(boxes).toEqual([FAILED_BOX]);
    await pickUp('wzz');
    await expectActive('secondary', 'wzz', [
      connectMeta('primary', 1),
      rtcConfig('secondary'),
      connectWzz('secondary'),
      rtcOffer(2),
      status(),
    ]);
  });

  it('calls by a Meta alternate only after the notice about Meta', async () => {
    await loadInbox('meta', 'meta');
    replies = [refused('provider_error', 'meta'), placed('secondary', 'meta')];
    choices = ['alternate', 'continue'];
    await tap();
    expect(boxes).toEqual([FAILED_BOX, META_BOX]);
    await pickUp('meta');
    await expectActive('secondary', 'meta', [
      connectMeta('primary', 1),
      connectMeta('secondary', 2),
      readConversation,
    ]);
  });

  it('only tells the failure when the server offers nothing', async () => {
    await loadInbox('meta', 'wzz');
    replies = [refused('provider_error', null)];
    await tap();
    expect(boxes).toEqual([]);
    await expectNoCall([connectMeta('primary', 1)], text('PROVIDER_ERROR'));
  });
});

describe('ZuckZap with a ZuckZap alternate', () => {
  beforeEach(() => loadInbox('wzz', 'wzz'));

  it.each(['line_disconnected', 'line_token_invalid'] as const)(
    'calls by the alternate after %s, each line with its converter',
    async reason => {
      replies = [refused(reason, 'wzz'), placed('secondary', 'wzz')];
      choices = ['alternate'];
      await tap();
      expect(boxes).toEqual([{ kind: 'line_failed', reason }]);
      await pickUp('wzz');
      await expectActive('secondary', 'wzz', [
        rtcConfig(),
        connectWzz('primary'),
        rtcConfig('secondary'),
        connectWzz('secondary'),
        rtcOffer(2),
        status(),
      ]);
    },
  );

  it('sends nothing more when the box is closed', async () => {
    replies = [refused('line_disconnected', 'wzz')];
    choices = ['cancel'];
    await tap();
    await expectNoCall([rtcConfig(), connectWzz('primary')]);
  });

  it('only tells that the alternate failed too', async () => {
    replies = [
      refused('line_disconnected', 'wzz'),
      refused('line_disconnected', null, 'secondary'),
    ];
    choices = ['alternate'];
    await tap();
    expect(boxes).toHaveLength(1);
    await expectNoCall(
      [rtcConfig(), connectWzz('primary'), rtcConfig('secondary'), connectWzz('secondary')],
      text('LINE_DISCONNECTED'),
    );
  });

  it('offers nothing when all lines are busy', async () => {
    const { data } = refused('lines_busy', null);
    replies = [{ status: 503, data }];
    await tap();
    expect(boxes).toEqual([]);
    await expectNoCall([rtcConfig(), connectWzz('primary')], text('LINES_BUSY'));
  });
});

describe('ZuckZap with a Meta alternate', () => {
  beforeEach(() => loadInbox('wzz', 'meta'));

  it.each(['line_disconnected', 'line_token_invalid', 'provider_unreachable'] as const)(
    'calls by the alternate after %s and the notice about Meta',
    async reason => {
      replies = [refused(reason, 'meta'), placed('secondary', 'meta')];
      choices = ['alternate', 'continue'];
      await tap();
      expect(boxes).toEqual([{ kind: 'line_failed', reason }, META_BOX]);
      await pickUp('meta');
      await expectActive('secondary', 'meta', [
        rtcConfig(),
        connectWzz('primary'),
        connectMeta('secondary', 2),
        readConversation,
      ]);
    },
  );

  it('tells that the contact got the request of the alternate', async () => {
    replies = [
      refused('line_disconnected', 'meta'),
      permissionRequired(null, { line: 'secondary' }),
    ];
    choices = ['alternate', 'continue'];
    await tap();
    expect(boxes).toHaveLength(2);
    expect(permission()).toBeUndefined();
    expect(permission('secondary')).toBe('waiting');
    await expectNoCall(
      [rtcConfig(), connectWzz('primary'), connectMeta('secondary', 2)],
      text('PERMISSION_REQUESTED'),
    );
  });

  it('sends nothing more when the notice about Meta is closed', async () => {
    replies = [refused('line_disconnected', 'meta')];
    choices = ['alternate', 'cancel'];
    await tap();
    expect(boxes).toHaveLength(2);
    await expectNoCall([rtcConfig(), connectWzz('primary')]);
  });
});

describe('Meta with a Meta alternate', () => {
  beforeEach(() => loadInbox('meta', 'meta'));

  it('calls by the alternate after both boxes', async () => {
    replies = [permissionRequired('meta'), placed('secondary', 'meta')];
    choices = ['alternate', 'continue'];
    await tap();
    expect(boxes).toEqual([PERMISSION_BOX('meta'), META_BOX]);
    await pickUp('meta');
    await expectActive('secondary', 'meta', [
      connectMeta('primary', 1),
      connectMeta('secondary', 2),
      readConversation,
    ]);
  });

  it('tells that the request of the alternate could not be sent', async () => {
    replies = [
      permissionRequired('meta'),
      permissionRequired(null, { line: 'secondary', sent: false }),
    ];
    choices = ['alternate', 'continue'];
    await tap();
    expect(permission('secondary')).toBeUndefined();
    await expectNoCall(
      [connectMeta('primary', 1), connectMeta('secondary', 2)],
      text('PERMISSION_REQUEST_FAILED'),
    );
  });
});

// The app does not read `offer_alternate`: with it off, the server sends no `alternate`.
describe.each([
  ['no alternate', null, true],
  ['the offer of the alternate off', 'wzz', false],
] as const)('an inbox with %s', (_, secondary, offerAlternate) => {
  it('tells that the contact got the request', async () => {
    await loadInbox('meta', secondary, offerAlternate);
    replies = [permissionRequired(null)];
    await tap();
    expect(boxes).toEqual([]);
    expect(permission()).toBe('waiting');
    await expectNoCall([connectMeta('primary', 1)], text('PERMISSION_REQUESTED'));
  });

  it('tells why ZuckZap refused', async () => {
    await loadInbox('wzz', secondary, offerAlternate);
    replies = [refused('line_disconnected', null)];
    await tap();
    expect(boxes).toEqual([]);
    await expectNoCall([rtcConfig(), connectWzz('primary')], text('LINE_DISCONNECTED'));
  });
});

describe('a server that knows none of the new fields', () => {
  const older = (provider: Provider): Reply => ({
    status: 200,
    data: { call_id: sid, conversation_id: 42, inbox_id: 7, provider, pickup_event: true },
  });

  it('places a call through Meta', async () => {
    await loadInbox('meta');
    replies = [older('meta')];
    await tap();
    await pickUp('meta');
    await expectActive('primary', 'meta', [connectMeta('primary', 1), readConversation]);
  });

  it('places a call through ZuckZap', async () => {
    await loadInbox('wzz');
    replies = [older('wzz')];
    await tap();
    await pickUp('wzz');
    await expectActive('primary', 'wzz', [
      rtcConfig(),
      connectWzz('primary'),
      rtcOffer(1),
      status(),
    ]);
  });

  it('sends the request for permission on its own', async () => {
    await loadInbox('meta');
    replies = [
      { status: 202, data: { permission_required: true, conversation_id: 42, inbox_id: 7 } },
    ];
    await tap();
    expect(boxes).toEqual([]);
    expect(permission()).toBe('waiting');
    await expectNoCall([connectMeta('primary', 1)], text('PERMISSION_REQUESTED'));
  });

  it.each([422, 502, 503])('tells what it wrote about a ZuckZap refusal (%s)', async code => {
    await loadInbox('wzz');
    replies = [{ status: code, data: { error: 'Texto do servidor.' } }];
    await tap();
    expect(boxes).toEqual([]);
    await expectNoCall([rtcConfig(), connectWzz('primary')], 'Texto do servidor.');
  });

  it('only tells that Meta refused', async () => {
    await loadInbox('meta');
    replies = [{ status: 422, data: { error: 'Texto do servidor.' } }];
    await tap();
    await expectNoCall([connectMeta('primary', 1)], text('OUTBOUND_FAILED'));
  });
});

describe('an incoming ZuckZap call', () => {
  const ring = async (line?: CallLine) => {
    const event: ArqosIncomingEvent = {
      call_id: sid,
      conversation_id: 42,
      inbox_id: 7,
      account_id: 3,
      contact_name: 'Ana',
      provider: 'wzz',
      ring_seconds: 15,
      ...(line ? { line } : {}),
    };
    arqosCallHandlers.incoming(store, event);
    await advance(0);
    expect(state().calls.calls).toEqual([
      expect.objectContaining({ callSid: sid, callDirection: 'inbound', isActive: false }),
    ]);
  };
  const answer = async () => {
    const joining = trackJoin(sid, run(callActions.joinCall(sid)).unwrap());
    await advance(0);
    last().change('connected');
    await advance(200);
    await expect(joining).resolves.toEqual({ status: 'joined' });
  };

  it('on the alternate of a Meta inbox is answered through the converter of that line', async () => {
    await loadInbox('meta', 'wzz');
    await ring('secondary');
    expect(requests).toEqual([rtcConfig('secondary')]);
    await answer();
    await expectActive('secondary', 'wzz', [rtcConfig('secondary'), rtcOffer(1), action('accept')]);
    expect(boxes).toEqual([]);
  });

  it('on the alternate goes on after a change of network, still by that line', async () => {
    await loadInbox('meta', 'wzz');
    await ring('secondary');
    await answer();
    await changeNetwork();
    await expectActive('secondary', 'wzz', [
      rtcConfig('secondary'),
      rtcOffer(1),
      action('accept'),
      rtcConfig('secondary'),
      rtcOffer(2),
    ]);
  });

  it('without a line, from an older server, is of the primary', async () => {
    await loadInbox('wzz');
    await ring();
    await answer();
    await expectActive('primary', 'wzz', [rtcConfig(), rtcOffer(1), action('accept')]);
  });
});
