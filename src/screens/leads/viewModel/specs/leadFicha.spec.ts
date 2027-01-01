import i18n from '@/i18n';
import type { Lead, LeadVisita } from '@/store/lead/leadTypes';
import type { Contact, Conversation, CustomAttribute } from '@/types';

import { camposDoContato, etapasVividas, visitaDaFicha } from '../leadFicha';

// Sábado, 26/12/2026, 12h em São Paulo.
const AGORA = Date.parse('2026-12-26T15:00:00Z');
const AGENTES = [{ id: 7, name: 'Rita' }];

describe('visitaDaFicha', () => {
  const ver = (
    visita: Partial<LeadVisita> | null,
    agendada?: object,
    { lead = {}, updatedAt = 10 }: { lead?: Partial<Lead>; updatedAt?: number } = {},
  ) =>
    visitaDaFicha(
      {
        etapa: 'atendimento',
        visita_sem_confirmacao: false,
        atualizada_em: 10,
        visita: visita && {
          quando: '2099-12-27T13:00:00Z',
          status: 'agendada',
          pre_reserva: false,
          ...visita,
        },
        ...lead,
      } as Lead,
      {
        customAttributes: agendada ? { visitaAgendada: agendada } : {},
        updatedAt,
      } as unknown as Conversation,
      AGENTES,
      AGORA,
    );
  const PASSOU = '2026-12-17T15:00:00Z';
  const situacao = (...args: Parameters<typeof ver>) => ver(...args)?.situacao;

  it.each([
    ['corretor', { por: 7 }, 'Confirmada por Rita'],
    ['corretor de fora da lista', { por: 8 }, 'Confirmada pelo corretor'],
    ['sem dizer quem', {}, 'Confirmada pelo corretor'],
    ['lead', { por: 'lead' }, 'Confirmada pelo lead'],
    ['lead, pelo status', { por: 7, status: 'confirmada_lead' }, 'Confirmada pelo lead'],
  ])('confirmada: %s', (_, agendada, texto) => {
    expect(ver({}, agendada)).toMatchObject({ quando: '27/12/2099, 10:00', situacao: texto });
  });

  it('a hora é a de São Paulo, com dois dígitos', () => {
    expect(ver({ quando: '2027-01-02T02:05:00Z' })?.quando).toBe('01/01/2027, 23:05');
  });

  it('em inglês, o mês vem antes', () => {
    const antes = i18n.locale;
    i18n.locale = 'en';
    try {
      expect(ver({})?.quando).toBe('12/27/2099, 10:00');
    } finally {
      i18n.locale = antes;
    }
  });

  it('a conversa ainda sem a visita não diz quem confirmou', () => {
    expect(situacao({})).toBe('');
  });

  it.each([
    ['corretor', { por: 7, status: 'nao_compareceu' }],
    ['lead', { por: 'lead', status: 'nao_compareceu' }],
    ['conversa ainda sem a visita', undefined],
  ])('quem não compareceu não aparece como confirmado: %s', (_, agendada) => {
    expect(situacao({ quando: PASSOU, status: 'nao_compareceu' }, agendada)).toBe('Não compareceu');
  });

  it.each(['agendada', 'confirmada_lead', 'remarcar'])('%s que já passou: vencida', status => {
    expect(ver({ quando: PASSOU, status }, { por: 7, status })).toMatchObject({
      quando: '17/12/2026, 12:00',
      situacao: 'Vencida',
    });
  });

  it('no dia dela, depois do horário, ainda não venceu', () => {
    const quando = '2026-12-26T14:00:00Z';
    expect(situacao({ quando }, { por: 7, status: 'agendada' })).toBe('Confirmada por Rita');
    expect(situacao({ quando, status: null, pre_reserva: true })).toBe('Ainda não confirmada');
  });

  it.each([
    ['realizada', 'atendimento'],
    ['agendada', 'visitou'],
  ])('%s com o lead em %s: não venceu', (status, etapa) => {
    expect(situacao({ quando: PASSOU, status }, { por: 7, status }, { lead: { etapa } })).toBe(
      'Confirmada por Rita',
    );
  });

  it.each([
    ['a lista', 20, 10, 'Não compareceu'],
    ['a conversa', 10, 20, 'Vencida'],
  ])('status diferentes: vale o mais novo, %s', (_, naLista, naConversa, texto) => {
    expect(
      situacao(
        { quando: PASSOU, status: 'nao_compareceu' },
        { por: 7, status: 'agendada' },
        { lead: { atualizada_em: naLista }, updatedAt: naConversa },
      ),
    ).toBe(texto);
  });

  it('pré-reserva: ainda não confirmada e, depois que passou, não foi', () => {
    expect(situacao({ status: null, pre_reserva: true })).toBe('Ainda não confirmada');
    expect(situacao({ quando: PASSOU, status: null, pre_reserva: true })).toBe(
      'Não foi confirmada',
    );
  });

  it('a confirmação que não saiu é dita', () => {
    expect(ver({}, {}, { lead: { visita_sem_confirmacao: true } })?.semConfirmacao).toBe(true);
    expect(ver({}, {})?.semConfirmacao).toBe(false);
  });

  it('sem visita, ou com a data ilegível, não há o que mostrar', () => {
    expect(ver(null)).toBeNull();
    expect(ver({ quando: 'amanhã' })).toBeNull();
  });
});

describe('camposDoContato', () => {
  const definicao = (chave: string, nome: string, tipo = 'text') =>
    ({
      attributeKey: chave,
      attributeDisplayName: nome,
      attributeDisplayType: tipo,
    }) as CustomAttribute;
  const contato = (extra: object) =>
    ({ phoneNumber: null, email: null, customAttributes: {}, ...extra }) as unknown as Contact;
  const umCampo = (tipo: string, valor: unknown) => {
    const campos = camposDoContato(contato({ customAttributes: { campo: valor } }), [
      definicao('campo', 'Campo', tipo),
    ]);
    return campos.map(({ valor: texto, url }) => (url ? { texto, url } : texto))[0];
  };

  it('telefone, e-mail e os atributos preenchidos, na ordem das definições', () => {
    expect(
      camposDoContato(
        contato({
          phoneNumber: '+55 00 00000-0000',
          email: 'ana@exemplo.com',
          customAttributes: { rendaFamiliar: 'até 10 mil', vazio: '', semDefinicao: 'x' },
        }),
        [
          definicao('renda_familiar', 'Renda familiar'),
          definicao('vazio', 'Campo vazio'),
          definicao('ausente', 'Campo ausente'),
        ],
      ),
    ).toEqual([
      { rotulo: 'Telefone', valor: '+55 00 00000-0000' },
      { rotulo: 'E-mail', valor: 'ana@exemplo.com' },
      { rotulo: 'Renda familiar', valor: 'até 10 mil' },
    ]);
  });

  it('sem contato, ou sem nada preenchido, não há campos', () => {
    expect(camposDoContato(undefined, [definicao('a', 'A')])).toEqual([]);
    expect(
      camposDoContato(contato({ customAttributes: undefined }), [definicao('a', 'A')]),
    ).toEqual([]);
  });

  it.each([
    ['checkbox', true, 'Sim'],
    ['checkbox', 'true', 'Sim'],
    ['checkbox', false, 'Não'],
    ['number', 0, '0'],
    ['list', ['Dois quartos', 'Varanda'], 'Dois quartos, Varanda'],
    ['text', '  ', undefined],
    ['list', [], undefined],
    // Saved as the midnight of the browser that wrote it: the day is the one in UTC.
    ['date', '2027-01-15T00:00:00.000Z', '15/01/2027'],
    ['date', '2027-01-15T03:00:00.000Z', '15/01/2027'],
    ['date', '2027-01-15', '15/01/2027'],
    ['date', 'depois do Natal', 'depois do Natal'],
    ['date', '2027-13-45', '2027-13-45'],
  ])('%s %j aparece como %j', (tipo, valor, texto) => {
    expect(umCampo(tipo, valor)).toBe(texto);
  });

  it('só o atributo de link, com http ou https, abre', () => {
    const url = 'HTTPS://exemplo.com/planta';
    expect(umCampo('link', url)).toEqual({ texto: url, url });
    expect(umCampo('link', ' http://exemplo.com ')).toMatchObject({ url: 'http://exemplo.com' });
    expect(umCampo('text', url)).toBe(url);
    for (const outro of ['javascript:alert(1)', 'tel:190', 'exemplo.com', 'file:///etc/x']) {
      expect(umCampo('link', outro)).toBe(outro);
    }
  });
});

describe('etapasVividas', () => {
  it('só as etiquetas de etapa, na ordem do atendimento', () => {
    expect(
      etapasVividas([
        'stage:visitarealizada',
        'fup-corretor',
        'stage:preco',
        'stage:nova',
        'visitar',
        'stage:visitar',
      ]),
    ).toEqual(['Preço', 'Quer visitar', 'Visita realizada']);
  });

  it('conhece as dez', () => {
    const etapas =
      'preco imagens plantas localizacao visitar visitaagendada visitarealizada simulacao precadastro reserva';
    expect(etapasVividas(etapas.split(' ').map(etapa => `stage:${etapa}`))).toEqual([
      'Preço',
      'Imagens',
      'Plantas',
      'Localização',
      'Quer visitar',
      'Visita agendada',
      'Visita realizada',
      'Simulação',
      'Pré-cadastro',
      'Reserva',
    ]);
  });

  it('sem etiquetas, nenhuma', () => {
    expect(etapasVividas(undefined)).toEqual([]);
  });
});
