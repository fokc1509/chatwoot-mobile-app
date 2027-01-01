import type { RootState } from '@/store';
import type { Conversation } from '@/types';
import { transformConversation } from '@/utils/camelCaseKeys';

import { selectArqosCallButton } from '../arqosCallButton';
import type { ArqosCallPermission } from '../arqosPermissionSlice';
import type { CallState } from '../callTypes';

const META = { id: 7, callingEnabled: true, whatsappCallingConfig: { provider: 'meta' } };
const WZZ = { ...META, whatsappCallingConfig: { provider: 'wzz' } };

type Overrides = {
  inbox?: object;
  calls?: Partial<CallState>;
  permissions?: Record<string, ArqosCallPermission>;
  converters?: Record<number, boolean>;
};
const stateWith = ({
  inbox = META,
  calls = {},
  permissions = {},
  converters = {},
}: Overrides = {}) =>
  ({
    auth: { user: { id: 1, account_id: 1 } },
    inboxes: { ids: [7], entities: { 7: inbox } },
    calls: { calls: [], placingCall: null, isJoining: false, ...calls },
    arqosPermissions: permissions,
    arqosConverters: Object.fromEntries(
      Object.entries(converters).map(([id, enabled]) => [`1:${id}`, enabled]),
    ),
  }) as unknown as RootState;

/** As the server sends it. */
const conversation = (status?: string, phone: string | null = '+550000000000'): Conversation =>
  transformConversation({
    id: 42,
    inbox_id: 7,
    additional_attributes: status ? { call_permission_status: status } : {},
    meta: { sender: { id: 3, phone_number: phone } },
  });

const call = (isActive: boolean) => ({
  calls: [{ callSid: 'wacid.1', callDirection: 'inbound' as const, isActive, addedAt: 1 }],
});

describe('selectArqosCallButton', () => {
  it('offers the call for a contact with a phone in a Meta calling inbox', () => {
    expect(selectArqosCallButton(stateWith(), conversation())).toBe('idle');
  });

  it.each([
    ['conversation', stateWith(), undefined],
    ['phone', stateWith(), conversation('APPROVED', null)],
    ['inbox', stateWith({ inbox: undefined }), { ...conversation(), inboxId: 8 }],
    [
      'calling in the inbox',
      stateWith({ inbox: { ...META, callingEnabled: false } }),
      conversation(),
    ],
    ['an answer about the converter of a wzz inbox', stateWith({ inbox: WZZ }), conversation()],
    [
      'a converter in a wzz inbox',
      stateWith({ inbox: WZZ, converters: { 7: false } }),
      conversation('APPROVED'),
    ],
    [
      'a converter in this wzz inbox',
      stateWith({ inbox: WZZ, converters: { 8: true } }),
      conversation(),
    ],
    [
      'calling in a wzz inbox with converter',
      stateWith({ inbox: { ...WZZ, callingEnabled: false }, converters: { 7: true } }),
      conversation(),
    ],
    [
      'an Arqos inbox',
      stateWith({ inbox: { id: 7, channelType: 'Channel::Whatsapp', voiceEnabled: true } }),
      conversation(),
    ],
  ])('is hidden without %s', (_, state, target) => {
    expect(selectArqosCallButton(state, target)).toBe('hidden');
  });

  it.each([
    ['an active call', call(true)],
    ['a ringing call', call(false)],
    ['a call being placed', { placingCall: { backend: 'arqos' as const } }],
    ['a call being answered', { isJoining: true }],
  ])('is busy during %s, even when approved', (_, calls) => {
    const state = stateWith({ calls, permissions: { '1:42': 'approved' } });
    expect(selectArqosCallButton(state, conversation())).toBe('busy');
    const wzz = stateWith({ inbox: WZZ, converters: { 7: true }, calls });
    expect(selectArqosCallButton(wzz, conversation())).toBe('busy');
  });

  it.each([undefined, 'APPROVED', 'REQUESTED', 'DENIED'])(
    'needs no permission in a wzz inbox with converter: %s',
    status => {
      const state = { inbox: WZZ, converters: { 7: true } };
      expect(selectArqosCallButton(stateWith(state), conversation(status))).toBe('idle');
      const known = stateWith({ ...state, permissions: { '1:42': 'waiting' } });
      expect(selectArqosCallButton(known, conversation(status))).toBe('idle');
    },
  );

  it.each([
    ['APPROVED', 'approved'],
    ['REQUESTED', 'waiting'],
    ['DENIED', 'idle'],
  ])('starts from what the conversation says: %s', (status, expected) => {
    expect(selectArqosCallButton(stateWith(), conversation(status))).toBe(expected);
  });

  it.each([
    ['approved', 'REQUESTED', 'approved'],
    ['waiting', 'APPROVED', 'waiting'],
    ['denied', 'APPROVED', 'idle'],
  ] as const)('prefers what happened with the app open: %s over %s', (known, status, expected) => {
    const state = stateWith({ permissions: { '1:42': known } });
    expect(selectArqosCallButton(state, conversation(status))).toBe(expected);
  });

  it.each(['waiting', 'approved', 'denied'] as const)(
    'ignores the permission of the alternate line: %s',
    known => {
      const inbox = {
        ...META,
        whatsappCallingConfig: { provider: 'meta', secondary: { provider: 'meta', enabled: true } },
      };
      const only = stateWith({ inbox, permissions: { '1:42:secondary': known } });
      expect(selectArqosCallButton(only, conversation())).toBe('idle');
      const both = { '1:42': 'approved', '1:42:secondary': known } as const;
      expect(selectArqosCallButton(stateWith({ inbox, permissions: both }), conversation())).toBe(
        'approved',
      );
    },
  );

  it('ignores the permission of the same number in another account', () => {
    const state = stateWith({ permissions: { '2:42': 'approved' } });
    expect(selectArqosCallButton(state, conversation())).toBe('idle');
  });
});
