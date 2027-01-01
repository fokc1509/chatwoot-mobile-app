import { VOICE_CALL_PROVIDERS } from '@/constants';
import type { Inbox } from '@/types/Inbox';
import { transformInbox } from '@/utils/camelCaseKeys';
import { getVoiceCallProvider } from '@/utils/inboxUtils';

import {
  arqosIncomingToCall,
  hasAnyArqosCalling,
  hasAnyWzzLine,
  hasArqosCalling,
  hasArqosMetaCalling,
  hasArqosWzzCalling,
  inboxLines,
  lineProvider,
  wzzLines,
} from '../arqosCallMapping';
import type { ArqosIncomingEvent, ArqosPendingCall, CallLine } from '../arqosCallTypes';

const NOW = 1_766_600_000_000;

const incoming: ArqosIncomingEvent = {
  call_id: 'wacid.ABC',
  sdp: 'v=0\r\noffer',
  from: '+5511999990000',
  conversation_id: 42,
  inbox_id: 7,
  account_id: 1,
  contact_name: 'Maria',
  provider: 'meta',
  ring_seconds: 15,
};

const pending: ArqosPendingCall = { ...incoming, direction: 'inbound', ring_seconds: 9 };

describe('arqosIncomingToCall', () => {
  it('maps a Meta incoming event', () => {
    expect(arqosIncomingToCall(incoming, NOW)).toEqual({
      callSid: 'wacid.ABC',
      backend: 'arqos',
      provider: VOICE_CALL_PROVIDERS.WHATSAPP,
      callDirection: 'inbound',
      inboxId: 7,
      accountId: 1,
      conversationDisplayId: 42,
      sdpOffer: 'v=0\r\noffer',
      caller: { name: 'Maria', phone: '+5511999990000' },
      ringExpiresAt: NOW + 15_000,
    });
  });

  it('sets neither the upstream call id nor the database conversation id', () => {
    const call = arqosIncomingToCall(incoming, NOW);
    expect(call).not.toHaveProperty('callId');
    expect(call).not.toHaveProperty('conversationId');
  });

  it('maps an inbound pending call, ringing only for the seconds left', () => {
    expect(arqosIncomingToCall(pending, NOW)).toMatchObject({
      callSid: 'wacid.ABC',
      ringExpiresAt: NOW + 9_000,
    });
  });

  it('accepts a contact without name or phone', () => {
    const call = arqosIncomingToCall({ ...incoming, contact_name: null, from: null }, NOW);
    expect(call?.caller).toEqual({ name: null, phone: null });
  });

  it.each<[string, Partial<ArqosPendingCall>]>([
    ['an unknown provider', { provider: 'other' }],
    ['no provider', { provider: undefined }],
    ['no sdp', { sdp: undefined }],
    ['a null sdp', { sdp: null }],
    ['an empty sdp', { sdp: '' }],
    ['no ring time', { ring_seconds: undefined }],
    ['ring time over', { ring_seconds: 0 }],
    ['a negative ring time', { ring_seconds: -3 }],
    ['an outbound call', { direction: 'outbound' }],
    ['no call id', { call_id: undefined }],
    ['an empty call id', { call_id: '' }],
    ['no inbox', { inbox_id: undefined }],
    ['a null inbox', { inbox_id: null as unknown as undefined }],
  ])('ignores %s', (_name, change) => {
    expect(arqosIncomingToCall({ ...pending, ...change }, NOW)).toBeNull();
  });

  it.each([
    ['event', { ...incoming, provider: 'wzz', sdp: null }],
    ['pending call', { ...pending, provider: 'wzz', sdp: undefined, ring_seconds: 15 }],
    ['event with an sdp', { ...incoming, provider: 'wzz' }],
  ])('maps a wzz %s without an offer', (_name, event) => {
    expect(arqosIncomingToCall(event, NOW)).toStrictEqual({
      callSid: 'wacid.ABC',
      backend: 'arqos',
      provider: VOICE_CALL_PROVIDERS.WHATSAPP,
      media: 'wzz',
      callDirection: 'inbound',
      inboxId: 7,
      accountId: 1,
      conversationDisplayId: 42,
      caller: { name: 'Maria', phone: '+5511999990000' },
      ringExpiresAt: NOW + 15_000,
    });
  });

  it('sets no media on a Meta call', () => {
    expect(arqosIncomingToCall(incoming, NOW)).not.toHaveProperty('media');
  });

  it.each<[string, Partial<ArqosPendingCall>]>([
    ['made by the company', { direction: 'outbound', ring_seconds: 0 }],
    ['made by the company, with time left', { direction: 'outbound' }],
    ['with no time left', { ring_seconds: 0 }],
    ['without a call id', { call_id: undefined }],
    ['without an inbox', { inbox_id: undefined }],
  ])('ignores a wzz call %s', (_name, change) => {
    const event = { ...pending, provider: 'wzz', sdp: null, ...change };
    expect(arqosIncomingToCall(event, NOW)).toBeNull();
  });
});

describe('hasArqosWzzCalling and hasArqosCalling', () => {
  const inbox = (provider: string, callingEnabled = true) =>
    ({ id: 7, callingEnabled, whatsappCallingConfig: { provider } }) as Inbox;

  it.each<[string, Inbox | undefined, boolean, boolean]>([
    ['wzz', inbox('wzz'), true, true],
    ['meta', inbox('meta'), false, true],
    ['wzz turned off', inbox('wzz', false), false, false],
    ['another provider', inbox('other'), false, false],
    ['no inbox', undefined, false, false],
  ])('%s', (_name, value, isWzz, isAny) => {
    expect(hasArqosWzzCalling(value)).toBe(isWzz);
    expect(hasArqosCalling(value)).toBe(isAny);
  });
});

describe('hasArqosMetaCalling', () => {
  const inbox = (fields: Partial<Inbox>) => ({ id: 7, ...fields }) as Inbox;

  it.each<[string, Inbox | undefined, boolean]>([
    [
      'enabled with meta',
      inbox({ callingEnabled: true, whatsappCallingConfig: { provider: 'meta' } }),
      true,
    ],
    [
      'enabled with wzz',
      inbox({ callingEnabled: true, whatsappCallingConfig: { provider: 'wzz' } }),
      false,
    ],
    [
      'disabled with meta',
      inbox({ callingEnabled: false, whatsappCallingConfig: { provider: 'meta' } }),
      false,
    ],
    ['meta without the flag', inbox({ whatsappCallingConfig: { provider: 'meta' } }), false],
    ['enabled without config', inbox({ callingEnabled: true }), false],
    ['no inbox', undefined, false],
  ])('%s', (_name, value, expected) => {
    expect(hasArqosMetaCalling(value)).toBe(expected);
  });

  it('reads the server payload and leaves the upstream voice provider off', () => {
    const fromServer = transformInbox({
      id: 7,
      channel_type: 'Channel::Api',
      calling_enabled: true,
      whatsapp_calling_config: { id: 3, provider: 'meta', enabled: true },
    });
    expect(hasArqosMetaCalling(fromServer)).toBe(true);
    expect(getVoiceCallProvider(fromServer)).toBeNull();
  });
});

describe('the lines of an inbox', () => {
  type Config = Inbox['whatsappCallingConfig'];
  const inbox = (config: Config, callingEnabled = true) =>
    ({ id: 7, callingEnabled, whatsappCallingConfig: config }) as Inbox;
  const wzz = { provider: 'wzz', enabled: true };
  const meta = { provider: 'meta', enabled: true };

  it.each<[string, Inbox | undefined, string | null, string | null]>([
    ['no inbox', undefined, null, null],
    ['no secondary', inbox({ provider: 'meta' }), 'meta', null],
    ['a null secondary', inbox({ provider: 'wzz', secondary: null }), 'wzz', null],
    ['a wzz secondary', inbox({ provider: 'meta', secondary: wzz }), 'meta', 'wzz'],
    ['a Meta secondary', inbox({ provider: 'wzz', secondary: meta }), 'wzz', 'meta'],
    ['two of a kind', inbox({ provider: 'wzz', secondary: wzz }), 'wzz', 'wzz'],
    [
      'a secondary switched off',
      inbox({ provider: 'meta', secondary: { ...wzz, enabled: false } }),
      'meta',
      null,
    ],
    [
      'an unknown secondary',
      inbox({ provider: 'meta', secondary: { ...wzz, provider: 'x' } }),
      'meta',
      null,
    ],
    ['an unknown primary', inbox({ provider: 'x', secondary: wzz }), null, 'wzz'],
    ['calling switched off', inbox({ provider: 'meta', secondary: wzz }, false), null, null],
  ])('%s', (_, value, primary, secondary) => {
    const providers = { primary, secondary };
    const lines = (['primary', 'secondary'] as CallLine[]).filter(line => providers[line]);
    expect(lineProvider(value, 'primary')).toBe(primary);
    expect(lineProvider(value, 'secondary')).toBe(secondary);
    expect(inboxLines(value)).toEqual(lines);
    expect(wzzLines(value)).toEqual(lines.filter(line => providers[line] === 'wzz'));
    expect(hasAnyArqosCalling(value)).toBe(lines.length > 0);
    expect(hasAnyWzzLine(value)).toBe([primary, secondary].includes('wzz'));
    // These answer for the primary line alone.
    expect(hasArqosCalling(value)).toBe(primary !== null);
    expect(hasArqosMetaCalling(value)).toBe(primary === 'meta');
    expect(hasArqosWzzCalling(value)).toBe(primary === 'wzz');
  });

  it('gives a call the line of its event, and none when the server names none', () => {
    const event = { ...pending, provider: 'wzz', sdp: null };
    const secondary = arqosIncomingToCall({ ...event, line: 'secondary' }, NOW);
    expect(secondary).toMatchObject({ line: 'secondary', media: 'wzz' });
    expect(arqosIncomingToCall({ ...incoming, line: 'secondary' }, NOW)?.line).toBe('secondary');
    expect(arqosIncomingToCall(event, NOW)?.line).toBeUndefined();
  });

  it.each(['primary', 'tertiary', '', null])('gives none for the line %p', line => {
    const call = arqosIncomingToCall({ ...incoming, line: line as CallLine }, NOW);
    expect(call).not.toBeNull();
    expect(call).not.toHaveProperty('line');
  });
});
