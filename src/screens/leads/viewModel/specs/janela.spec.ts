import { transformConversation, transformInbox } from '@/utils/camelCaseKeys';

import { janelaDeResposta } from '../janela';

// The cases of the web's `janela.spec.js`, with the shapes of the server: what is checked is also
// that its fields arrive here through the app's transforms.

const AGORA = Date.parse('2026-12-26T15:00:00Z');
const HORA = 3600000;

const WHATSAPP = { channel_type: 'Channel::Whatsapp' };
const api = (horas?: string | number) => ({
  channel_type: 'Channel::Api',
  additional_attributes: { agent_reply_time_window: horas },
});
const recebidaHa = (horas: number) => ({
  message_type: 0,
  created_at: (AGORA - horas * HORA) / 1000,
});
const enviadaHa = (horas: number) => ({ ...recebidaHa(horas), message_type: 1 });

const janela = (inbox: object, messages: object[], extra = {}) =>
  janelaDeResposta(
    transformConversation({ can_reply: true, messages, ...extra }),
    transformInbox(inbox),
    AGORA,
  );

describe('janelaDeResposta', () => {
  it.each([
    ['WhatsApp', WHATSAPP, 24],
    ['Twilio', { channel_type: 'Channel::TwilioSms', medium: 'whatsapp' }, 24],
    ['API com prazo', api('24'), 24],
    ['API com outro prazo', api(48), 48],
    ['API com prazo lido como no servidor', api('24h'), 24],
  ])('%s: conta da última fala do lead', (_, inbox, horas) => {
    expect(janela(inbox, [recebidaHa(30), recebidaHa(19), enviadaHa(1)])).toEqual({
      aberta: true,
      fechaEm: AGORA + (horas - 19) * HORA,
    });
  });

  it.each([
    ['API sem prazo', { channel_type: 'Channel::Api' }],
    ['API com prazo vazio', api('')],
    ['API com prazo zero', api('0')],
    ['API com prazo negativo', api(-1)],
    ['SMS', { channel_type: 'Channel::TwilioSms', medium: 'sms' }],
    ['site', { channel_type: 'Channel::WebWidget' }],
  ])('%s não tem janela', (_, inbox) => {
    expect(janela(inbox, [recebidaHa(1)])).toBeNull();
  });

  it('caixa ainda não carregada não tem janela', () => {
    const conversa = transformConversation({ can_reply: true, messages: [recebidaHa(1)] });
    expect(janelaDeResposta(conversa, undefined, AGORA)).toBeNull();
  });

  it('sem a fala do lead entre as mensagens carregadas, só diz que está aberta', () => {
    expect(janela(WHATSAPP, [enviadaHa(1)])).toEqual({ aberta: true, fechaEm: null });
  });

  it('fechada pelo servidor, ou pelo relógio antes de o servidor avisar', () => {
    const fechada = { aberta: false, fechaEm: null };

    expect(janela(WHATSAPP, [], { can_reply: false })).toEqual(fechada);
    expect(janela(WHATSAPP, [], { can_reply: undefined })).toEqual(fechada);
    expect(janela(WHATSAPP, [recebidaHa(24)])).toEqual(fechada);
    // Hours later, with the screen still open and no new message.
    expect(
      janela(WHATSAPP, [recebidaHa(30)], { last_activity_at: recebidaHa(30).created_at }),
    ).toEqual(fechada);
  });

  describe('com a marca do servidor', () => {
    const comMarca = (ate: number | null, extra = {}) =>
      janela(api(undefined), [recebidaHa(1)], {
        janela_24h: { ate: ate && ate / 1000, lida: true },
        last_activity_at: AGORA / 1000,
        ...extra,
      });
    const fechada = { aberta: false, fechaEm: null };

    it('vale o horário dela, e não a conta das mensagens', () => {
      const ate = AGORA + 5 * HORA;
      expect(comMarca(ate)).toEqual({ aberta: true, fechaEm: ate });
      expect(
        janela(WHATSAPP, [recebidaHa(1)], { janela_24h: { ate: ate / 1000, lida: true } }),
      ).toEqual({ aberta: true, fechaEm: ate });
    });

    it('fechada: vencida, recusada pela Meta, nunca aberta ou barrada pelo servidor', () => {
      expect(comMarca(AGORA)).toEqual(fechada);
      expect(comMarca(null, { can_reply: false })).toEqual(fechada);
      expect(comMarca(null)).toEqual(fechada);
      expect(comMarca(AGORA + HORA, { can_reply: false })).toEqual(fechada);
    });
  });

  // With the switch off on the server the reply box follows the old rule, and so does the screen.
  describe('com a marca que o servidor ainda não lê', () => {
    const semLeitura = (inbox: object, ate: number | null, mensagem = recebidaHa(1)) =>
      janela(inbox, [mensagem], {
        janela_24h: { ate: ate && ate / 1000, lida: false },
        last_activity_at: mensagem.created_at,
      });
    const contaDaFala = { aberta: true, fechaEm: AGORA + 23 * HORA };

    it('fechada pela recusa da Meta: vale a conta da última fala', () => {
      expect(semLeitura(api('24'), AGORA - HORA)).toEqual(contaDaFala);
    });

    it('caixa sem prazo configurado: não tem janela, mesmo com a marca vencida', () => {
      expect(semLeitura(api(undefined), AGORA - HORA, recebidaHa(30))).toBeNull();
    });

    it('conversa sem marca gravada: vale a conta da última fala', () => {
      expect(semLeitura(api('24'), null)).toEqual(contaDaFala);
    });
  });

  it('nota privada recebida não é fala do lead', () => {
    const nota = { ...recebidaHa(1), private: true };

    expect(janela(WHATSAPP, [recebidaHa(25), nota])?.aberta).toBe(false);
    expect(janela(WHATSAPP, [nota])).toEqual({ aberta: true, fechaEm: null });
  });

  it.each([25, 19])(
    'com mensagem mais nova que as carregadas (última há %i h), vale o servidor, sem horário',
    horas => {
      const maisNova = { last_activity_at: recebidaHa(2).created_at };

      expect(janela(WHATSAPP, [recebidaHa(horas)], maisNova)).toEqual({
        aberta: true,
        fechaEm: null,
      });
      expect(janela(WHATSAPP, [recebidaHa(horas)], { ...maisNova, can_reply: false })).toEqual({
        aberta: false,
        fechaEm: null,
      });
    },
  );
});
