import type { Conversation } from '@/types';

import { arqosCallerOf, arqosOutboundCall, fixAnswerSetup } from '../arqosOutbound';

describe('fixAnswerSetup', () => {
  it('makes an answer that leaves the role open active, in every media section', () => {
    expect(
      fixAnswerSetup('v=0\r\na=setup:actpass\r\nm=audio\r\na=setup:actpass\r\na=mid:0\r\n'),
    ).toBe('v=0\r\na=setup:active\r\nm=audio\r\na=setup:active\r\na=mid:0\r\n');
  });

  it.each(['a=setup:active', 'a=setup:passive', 'm=audio'])('keeps %s', line => {
    expect(fixAnswerSetup(`v=0\r\n${line}\r\n`)).toBe(`v=0\r\n${line}\r\n`);
  });
});

describe('arqosOutboundCall', () => {
  it('describes a call that the Arqos server controls, without a turn to answer', () => {
    const call = arqosOutboundCall({
      callId: 'wacid.1',
      accountId: 3,
      conversationDisplayId: 42,
      inboxId: 7,
      caller: { name: 'Ana', phone: '+5511999990000' },
    });
    expect(call).toEqual({
      callSid: 'wacid.1',
      backend: 'arqos',
      provider: 'whatsapp',
      callDirection: 'outbound',
      accountId: 3,
      conversationDisplayId: 42,
      inboxId: 7,
      caller: { name: 'Ana', phone: '+5511999990000' },
    });
  });

  it('says when the audio goes through the converter', () => {
    const call = { callId: 'wzz.1', accountId: 3, conversationDisplayId: 42, inboxId: 8 };
    expect(arqosOutboundCall({ ...call, media: 'wzz' })).toMatchObject({ media: 'wzz' });
  });
});

describe('arqosCallerOf', () => {
  it('takes the contact of the conversation', () => {
    const sender = { name: 'Ana', phoneNumber: '+5511999990000', thumbnail: 'https://a/b.png' };
    expect(arqosCallerOf({ meta: { sender } } as unknown as Conversation)).toEqual({
      name: 'Ana',
      phone: '+5511999990000',
      avatar: 'https://a/b.png',
    });
  });

  it('is undefined without a contact', () => {
    expect(arqosCallerOf(undefined)).toBeUndefined();
    expect(arqosCallerOf({ meta: {} } as unknown as Conversation)).toBeUndefined();
  });
});
