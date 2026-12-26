import { VOICE_CALL_PROVIDERS } from '@/constants';
import type { Inbox } from '@/types/Inbox';
import { transformInbox } from '@/utils/camelCaseKeys';
import { getVoiceCallProvider } from '@/utils/inboxUtils';

import { arqosIncomingToCall, hasArqosMetaCalling } from '../arqosCallMapping';
import type { ArqosIncomingEvent, ArqosPendingCall } from '../arqosCallTypes';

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
    ['the wzz provider', { provider: 'wzz' }],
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
