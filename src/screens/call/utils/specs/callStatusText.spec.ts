import i18n from '@/i18n';
import en from '@/i18n/en.json';
import ptBR from '@/i18n/pt_BR.json';
import type { LiveCall } from '@/store/call/callTypes';
import { callTimerStart } from '@/utils/voiceCallUtils';

import { callStatusText } from '../callStatusText';

const placed = (extra: Partial<LiveCall> = {}): LiveCall => ({
  callSid: 'CA1',
  provider: 'twilio',
  callDirection: 'outbound',
  isActive: true,
  addedAt: 1,
  activeSince: 1000,
  ...extra,
});

describe('callStatusText', () => {
  it('shows ringing on a placed Twilio call until the contact answers', () => {
    const call = placed({ providerStatus: 'ringing' });
    expect(callStatusText(call, '00:05', { isConnected: true })).toBe(
      i18n.t('CONVERSATION.VOICE_WIDGET.RINGING'),
    );
    expect(callStatusText(placed(), '00:05', { isConnected: true })).toBe(
      i18n.t('CONVERSATION.VOICE_WIDGET.CALLING'),
    );
    expect(callTimerStart(call, call.activeSince)).toBeUndefined();
  });

  it('shows the timer from the answer once the contact picks up', () => {
    const call = placed({ providerStatus: 'in-progress', answeredAt: 5000 });
    expect(callStatusText(call, '00:05', { isConnected: true })).toBe('00:05');
    expect(callTimerStart(call, call.activeSince)).toBe(5000);
  });

  it('times other calls from when this device joined', () => {
    const inbound = placed({ callDirection: 'inbound' });
    const whatsapp = placed({ provider: 'whatsapp' });
    expect(callStatusText(inbound, '00:05', { isConnected: true })).toBe('00:05');
    expect(callTimerStart(inbound, 1000)).toBe(1000);
    expect(callTimerStart(whatsapp, 1000)).toBe(1000);
  });

  describe('while a ZuckZap call is reconnecting', () => {
    const wzz = placed({ provider: 'whatsapp', backend: 'arqos', media: 'wzz' });

    it('keeps the timer beside the notice on an active call', () => {
      expect(callStatusText(wzz, '00:05', { isConnected: true, isReconnecting: true })).toBe(
        'Reconectando… 00:05',
      );
    });

    it('shows only the notice on a call that still rings', () => {
      const ringing = { ...wzz, isActive: false, activeSince: undefined };
      expect(callStatusText(ringing, '00:00', { isConnected: false, isReconnecting: true })).toBe(
        'Reconectando…',
      );
    });

    it('comes before the hold notice', () => {
      expect(
        callStatusText(wzz, '00:05', { isConnected: true, isOnHold: true, isReconnecting: true }),
      ).toBe('Reconectando… 00:05');
    });

    it.each([undefined, false])('changes nothing when the flag is %s', isReconnecting => {
      const text = (flags: Partial<Parameters<typeof callStatusText>[2]>) =>
        callStatusText(wzz, '00:05', { isConnected: false, ...flags, isReconnecting });
      expect(text({ isConnected: true })).toBe('00:05');
      expect(text({ isConnected: true, isOnHold: true })).toBe(
        i18n.t('CONVERSATION.VOICE_WIDGET.ON_HOLD'),
      );
      expect(text({ isConnecting: true })).toBe(i18n.t('CONVERSATION.VOICE_WIDGET.CONNECTING'));
      expect(text({ isIncoming: true })).toBe(i18n.t('CONVERSATION.VOICE_WIDGET.INCOMING_CALL'));
      expect(text({})).toBe(i18n.t('CONVERSATION.VOICE_WIDGET.RINGING'));
    });
  });

  it('has the reconnect texts in both languages', () => {
    expect(ptBR.CONVERSATION.CALLS.ARQOS).toMatchObject({
      RECONNECTING: 'Reconectando…',
      CONNECTION_LOST: expect.stringMatching(/\S/),
    });
    expect(en.CONVERSATION.CALLS.ARQOS).toMatchObject({
      RECONNECTING: 'Reconnecting…',
      CONNECTION_LOST: expect.stringMatching(/\S/),
    });
  });
});
