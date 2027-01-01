import type { RootState } from '@/store';
import type { Conversation } from '@/types';
import type { Inbox } from '@/types/Inbox';

import {
  arqosDeclineLabelKey,
  canCallThroughInbox,
  selectCallConversationId,
  selectDeclineLabelKey,
  selectHasArqosCalling,
  selectHasArqosCallingInbox,
  showsHoldControl,
} from '../arqosCallSelectors';
import type { LiveCall } from '../callTypes';

const ME = 1;
const PASS = 'CONVERSATION.CALLS.ARQOS.PASS';
const DECLINE = 'CONVERSATION.CALLS.ARQOS.DECLINE';

const arqosCall: LiveCall = {
  callSid: 'wacid.1',
  backend: 'arqos',
  provider: 'whatsapp',
  callDirection: 'inbound',
  accountId: 1,
  conversationDisplayId: 42,
  isActive: false,
  addedAt: 1,
};
const upstreamCall: LiveCall = {
  ...arqosCall,
  backend: undefined,
  conversationDisplayId: undefined,
  conversationId: 9,
};
const conversation = (assigneeId?: number, id = 42, assigneeType?: 'User' | 'AgentBot') =>
  ({
    id,
    meta: { assignee: assigneeId ? { id: assigneeId } : undefined, assigneeType },
  }) as Conversation;
const stateWith = (conversations: Conversation[], accountId = 1) =>
  ({
    auth: { user: { id: ME, account_id: accountId } },
    conversations: {
      ids: conversations.map(entry => entry.id),
      entities: Object.fromEntries(conversations.map(entry => [entry.id, entry])),
    },
  }) as unknown as RootState;

describe('calling in the app', () => {
  const inbox = (id: number, provider: string, callingEnabled = true) =>
    ({ id, callingEnabled, whatsappCallingConfig: { provider } }) as Inbox;
  const withInboxes = (inboxes: Inbox[], converters: Record<number, boolean> = {}) =>
    ({
      auth: { user: { id: 1, account_id: 1 } },
      inboxes: {
        ids: inboxes.map(({ id }) => id),
        entities: Object.fromEntries(inboxes.map(entry => [entry.id, entry])),
      },
      arqosConverters: Object.fromEntries(
        Object.entries(converters).map(([id, enabled]) => [`1:${id}`, enabled]),
      ),
    }) as unknown as RootState;

  it.each<[string, Inbox, Record<number, boolean>, boolean, boolean]>([
    ['Meta', inbox(7, 'meta'), {}, true, true],
    ['Meta switched off', inbox(7, 'meta', false), {}, false, false],
    ['wzz with converter', inbox(7, 'wzz'), { 7: true }, true, true],
    ['wzz switched off', inbox(7, 'wzz', false), { 7: true }, false, false],
    ['wzz without converter', inbox(7, 'wzz'), { 7: false }, false, true],
    ['wzz unknown', inbox(7, 'wzz'), { 8: true }, false, true],
    ['no calling', { id: 7 } as Inbox, { 7: true }, false, false],
  ])('%s', (_, entry, converters, canCall, isConfigured) => {
    const state = withInboxes([{ id: 1 } as Inbox, entry], converters);
    expect(canCallThroughInbox(state, entry)).toBe(canCall);
    expect(selectHasArqosCalling(state)).toBe(canCall);
    expect(selectHasArqosCallingInbox(state)).toBe(isConfigured);
  });

  it('counts the secondary line to receive calls, but not to place one', () => {
    const secondary = { provider: 'wzz', enabled: true };
    const entry = {
      ...inbox(7, 'wzz'),
      whatsappCallingConfig: { provider: 'wzz', secondary },
    } as Inbox;
    const state = {
      ...withInboxes([entry], { 7: false }),
      arqosConverters: { '1:7': false, '1:7:secondary': true },
    } as RootState;
    expect(canCallThroughInbox(state, entry)).toBe(false);
    expect(selectHasArqosCalling(state)).toBe(true);
    expect(selectHasArqosCallingInbox(state)).toBe(true);
  });

  it('is not possible without an inbox', () => {
    expect(canCallThroughInbox(withInboxes([]), undefined)).toBe(false);
    expect(selectHasArqosCalling(withInboxes([], { 7: true }))).toBe(false);
  });
});

describe('arqosDeclineLabelKey', () => {
  it.each([
    ['assigned to me', conversation(ME), DECLINE],
    ['assigned to me, as the server names it', conversation(ME, 42, 'User'), DECLINE],
    ['assigned to a bot with my id', conversation(ME, 42, 'AgentBot'), PASS],
    ['assigned to someone else', conversation(2), PASS],
    ['without an assignee', conversation(), PASS],
    ['that is unknown', undefined, PASS],
    ['that is not the one of the call', conversation(ME, 43), PASS],
  ])('for a conversation %s', (_, known, key) => {
    expect(arqosDeclineLabelKey(arqosCall, known, ME)).toBe(key);
  });

  it('is Pass when the user is unknown', () => {
    expect(arqosDeclineLabelKey(arqosCall, conversation(), undefined)).toBe(PASS);
  });
});

describe('selectDeclineLabelKey', () => {
  it('finds the conversation by its number', () => {
    expect(selectDeclineLabelKey(stateWith([conversation(ME)]), arqosCall)).toBe(DECLINE);
    expect(selectDeclineLabelKey(stateWith([]), arqosCall)).toBe(PASS);
  });

  it('does not match the same number in another account', () => {
    expect(selectDeclineLabelKey(stateWith([conversation(ME)], 2), arqosCall)).toBe(PASS);
  });

  it('keeps the upstream label for other calls', () => {
    const state = stateWith([conversation(ME)]);
    expect(selectDeclineLabelKey(state, upstreamCall)).toBe(
      'CONVERSATION.VOICE_WIDGET.REJECT_CALL',
    );
  });
});

describe('selectCallConversationId', () => {
  it('opens the conversation of an Arqos call only when the app has it', () => {
    expect(selectCallConversationId(stateWith([conversation()]), arqosCall)).toBe(42);
    expect(selectCallConversationId(stateWith([]), arqosCall)).toBeUndefined();
    expect(selectCallConversationId(stateWith([conversation()], 2), arqosCall)).toBeUndefined();
  });

  it('does not change other calls', () => {
    expect(selectCallConversationId(stateWith([]), upstreamCall)).toBe(9);
    expect(selectCallConversationId(stateWith([]), null)).toBeUndefined();
  });
});

describe('showsHoldControl', () => {
  it('hides hold for Arqos calls only', () => {
    expect(showsHoldControl(arqosCall, false)).toBe(false);
    expect(showsHoldControl(upstreamCall, false)).toBe(true);
  });

  it('lets the user resume an Arqos call that the phone put on hold', () => {
    expect(showsHoldControl(arqosCall, true)).toBe(true);
  });
});
