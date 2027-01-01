import i18n from '@/i18n';
import en from '@/i18n/en.json';
import ptBR from '@/i18n/pt_BR.json';
import type { Lead, Vendido } from '@/store/lead/leadTypes';

import {
  cartaoDoLead,
  diaDoAno,
  empreendimentoDe,
  horaDoDia,
  linhaDeEstado,
  linhaDoLembrete,
  nomeDaEtapa,
  oQueFazer,
  prazoDaFicha,
  prazoDeDevolucao,
  prazoVencido,
  quandoPorExtenso,
  tempoAte,
  textoDaJanela,
  visitaVenceu,
  voltaDoLancamento,
} from '../leadTexto';

// Sábado, 26/12/2026, 12h em São Paulo.
const AGORA = Date.parse('2026-12-26T15:00:00Z');
const MIN = 60000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;

const em = (ms: number) => new Date(AGORA + ms).toISOString();
const estado = (lead: Partial<Lead>) => linhaDeEstado(lead as Lead, AGORA);
const visitaEm = (quando: string, extra = {}) => ({
  quando,
  status: 'agendada',
  pre_reserva: false,
  ...extra,
});

describe('linhaDeEstado', () => {
  it.each([
    ['simulacao', 'Simulação'],
    ['reserva', 'Reserva'],
    ['analise_credito', 'Análise de crédito'],
  ])('em negociação, mostra a situação: %s', (negociacao, texto) => {
    expect(estado({ coluna: 'proposta', etapa: 'proposta', negociacao })).toBe(texto);
  });

  it.each([
    [-20 * MIN, 'Espera há 20 min'],
    [-2 * HORA, 'Espera há 2 h'],
    [-DIA, 'Espera há 1 dia'],
    [-3 * DIA, 'Espera há 3 dias'],
    // Relógio do aparelho atrasado em relação ao servidor.
    [10000, 'Espera há 1 min'],
  ])('precisam, espera deslocada em %i ms: %s', (ms, texto) => {
    expect(estado({ coluna: 'precisam', espera_resposta: true, espera_desde: em(ms) })).toBe(texto);
  });

  it('respondido só pela supervisão, diz isso no lugar da espera', () => {
    const lead = {
      coluna: 'precisam',
      motivo: 'responder',
      espera_resposta: true,
      espera_desde: em(-2 * HORA),
    };

    expect(estado({ ...lead, supervisao_respondeu: true })).toBe(
      'A supervisão respondeu. Fale com o lead',
    );
    expect(estado({ ...lead, supervisao_respondeu: false })).toBe('Espera há 2 h');
  });

  it.each([
    ['2026-12-26T18:30:00Z', 'Visita hoje 15h30'],
    // Já passou, mas o dia ainda não acabou: a visita não venceu.
    ['2026-12-26T15:00:00Z', 'Visita hoje às 12:00'],
    ['2026-12-26T12:05:00Z', 'Visita hoje às 09:05'],
    ['2026-12-27T13:00:00Z', 'Visita amanhã 10h'],
    // 23h de amanhã em São Paulo já é dia 28 em UTC.
    ['2026-12-28T02:00:00Z', 'Visita amanhã 23h'],
    ['2027-01-04T12:05:00Z', 'Visita 04/01 9h05'],
  ])('visita em %s: %s', (quando, texto) => {
    expect(estado({ coluna: 'visita', visita: visitaEm(quando) })).toBe(texto);
  });

  it('precisam sem espera mostra a visita a cuidar', () => {
    const lead = {
      coluna: 'precisam',
      motivo: 'visita_passou',
      espera_desde: null,
      visita: visitaEm('2026-12-25T13:00:00Z'),
      etapa: 'atendimento',
    };

    expect(estado(lead)).toBe('Visita ontem 10h');
    expect(estado({ ...lead, visita: null })).toBe('Em atendimento');
  });

  it.each([
    [em(-14 * HORA), 'Sem resposta sua há 14 h'],
    [null, 'Retomar contato'],
  ])('retomar contato em silêncio desde %s: %s', (desde, texto) => {
    const retomar = { desde, devolve_em: null, destino: null };

    expect(estado({ coluna: 'precisam', motivo: 'retomar_contato', retomar })).toBe(texto);
  });

  // O lead ainda não falou: `espera_desde` é a hora em que ele chegou ao corretor.
  it('primeiro contato conta desde que o lead chegou, sem dizer que ele espera resposta', () => {
    const lead = {
      coluna: 'precisam',
      motivo: 'primeiro_contato',
      espera_resposta: false,
      espera_desde: em(-2 * DIA),
      etapa: 'atendimento',
    };

    expect(estado(lead)).toBe('Aguarda contato há 2 dias');
    expect(estado({ ...lead, espera_desde: null })).toBe('Primeiro contato');
  });

  it('sem fala do lead, a pré-reserva do lead novo mostra a visita, e não a espera', () => {
    expect(
      estado({
        coluna: 'precisam',
        motivo: 'confirmar_visita',
        espera_resposta: false,
        espera_desde: em(-2 * DIA),
        visita: { quando: em(DIA), status: null, pre_reserva: true },
      }),
    ).toBe('Visita amanhã 12h');
  });

  it('visita sem data diz isso, e não a etapa', () => {
    expect(
      estado({
        coluna: 'precisam',
        motivo: 'visita_sem_data',
        etapa: 'atendimento',
        visita: null,
      }),
    ).toBe('Visita sem data');
  });

  it('visita atrasada conta os dias, mesmo com o lead esperando', () => {
    const lead = {
      coluna: 'precisam',
      motivo: 'visita_passou',
      visita: visitaEm(em(-9 * DIA)),
      visita_atrasada: true,
    };

    expect(estado(lead)).toBe('Visita há 9 dias');
    expect(estado({ ...lead, espera_desde: em(-HORA) })).toBe('Visita há 9 dias');
  });

  it('com a IA mostra desde quando', () => {
    expect(estado({ coluna: 'com_ia', com_ia_desde: em(-3 * DIA) })).toBe('Com a IA há 3 dias');
    expect(estado({ coluna: 'com_ia', com_ia_desde: null })).toBe('Com a IA');
  });

  it.each([
    ['adiados', em(4 * DIA), 'Volta em 4 dias'],
    // Recém-adiado por 15 dias: não vira 14 no minuto seguinte.
    ['adiados', em(15 * DIA - MIN), 'Volta em 15 dias'],
    ['adiados', em(-5 * MIN), 'Volta vencida'],
    ['adiados', null, 'Em espera, sem data de volta'],
    ['lembrar_depois', null, 'Lembrar depois'],
    ['aguardando_lancamento', null, 'Aguardando lançamento'],
    ['fora_chatwoot', null, 'Fora do Chatwoot'],
  ])('parados em %s, volta %s: %s', (subgrupo, adiadoAte, texto) => {
    expect(estado({ coluna: 'parados', subgrupo, adiado_ate: adiadoAte })).toBe(texto);
  });

  it.each([
    [em(50 * DIA), 'Volta em 14/02'],
    // 22h do dia 23 em São Paulo.
    ['2027-02-24T01:00:00Z', 'Volta em 23/02'],
    // O vencido pode esperar a vez de voltar.
    [em(-MIN), 'Volta vencida'],
    [em(0), 'Volta vencida'],
    [null, 'Aguardando lançamento'],
    [undefined, 'Aguardando lançamento'],
  ])('aguardando lançamento até %s: %s', (lancamento_ate, texto) => {
    const subgrupo = 'aguardando_lancamento';
    expect(estado({ coluna: 'parados', subgrupo, parado_em: subgrupo, lancamento_ate })).toBe(
      texto,
    );
  });

  it('a data do lançamento só conta para quem está aguardando', () => {
    const lancamento_ate = em(50 * DIA);
    const adiado = { subgrupo: 'adiados', parado_em: 'adiados', adiado_ate: em(4 * DIA) };
    expect(estado({ coluna: 'parados', ...adiado, lancamento_ate })).toBe('Volta em 4 dias');
    expect(voltaDoLancamento({ parado_em: null, lancamento_ate }, AGORA)).toBeNull();

    // Com lembrete, o lead fica em outro subgrupo: o cartão diz o dele, e o topo da tela, a volta.
    const parado_em = 'aguardando_lancamento';
    const comLembrete = { coluna: 'parados', subgrupo: 'lembrar_depois', parado_em };
    expect(estado({ ...comLembrete, lancamento_ate })).toBe('Lembrar depois');
    expect(voltaDoLancamento({ parado_em, lancamento_ate }, AGORA)).toBe('Volta em 14/02');
  });

  it.each([
    ['atendimento', 'atendimento', 'Em atendimento'],
    ['atendimento', 'venda', 'Venda'],
    ['pos_visita', 'visitou', 'Visitou'],
    ['proposta', 'proposta', 'Em negociação'],
  ])('%s na etapa %s: %s', (coluna, etapa, texto) => {
    expect(estado({ coluna, etapa })).toBe(texto);
  });
});

describe('linhaDoLembrete', () => {
  const linha = (quando: number, tipo: string, ms: number) =>
    linhaDoLembrete(
      { lembrete: { quando: em(quando), nota: null, prazo: { tipo, em: em(ms) } } },
      AGORA,
    );

  // Com o prazo já passado, o servidor responde a hora de agora: ela não é a do vencimento.
  it.each([30000, 0, -HORA])('prazo vencido (%i ms): sem hora', ms => {
    expect(linha(2 * DIA, 'prazo', ms)).toBe('Lembrar segunda, 12h · Prazo vencido');
    expect(linha(-HORA, 'prazo', ms)).toBe('Prazo vencido');
  });

  it('prazo a vencer mostra a hora; a cobrança aberta já tem a etiqueta dela', () => {
    expect(linha(-HORA, 'prazo', MIN)).toBe('Falar até hoje, 12h01');
    expect(linha(-HORA, 'cobranca', -MIN)).toBeNull();
  });

  it('sem lembrete: nada', () => {
    expect(linhaDoLembrete({ lembrete: null }, AGORA)).toBeNull();
  });
});

describe('prazoDaFicha', () => {
  const ficha = (tipo: string, ms: number) => prazoDaFicha({ tipo, em: em(ms) }, AGORA);

  it.each([
    ['prazo', 4 * HORA + 6 * MIN, 'Fale com o lead até hoje, 16h06', false],
    ['prazo', 2 * DIA, 'Fale com o lead até segunda, 12h', false],
    ['prazo', 8 * DIA, 'Fale com o lead até 03/01, 12h', false],
    ['cobranca', 4 * HORA, 'Cobrança aberta. Responda até hoje, 16h', true],
    ['cobranca', 0, 'O prazo para falar com o lead venceu hoje, 12h', true],
    ['cobranca', -13 * HORA, 'O prazo para falar com o lead venceu 25/12, 23h', true],
  ])('%s, daqui a %i ms: %s', (tipo, ms, texto, urgente) => {
    expect(ficha(tipo, ms)).toEqual({ texto, urgente });
  });

  // Com o prazo já passado, o servidor responde a hora de agora: ela não é a do vencimento.
  it.each([30000, 0, -HORA])('prazo vencido e cobrança por abrir (%i ms): sem hora', ms => {
    expect(ficha('prazo', ms)).toEqual({
      texto: 'O prazo para falar com o lead venceu',
      urgente: true,
    });
  });

  it('lead mantido: o texto do pop-up, até a trégua vencer', () => {
    expect(ficha('mantido', 15 * DIA)).toEqual({
      texto: 'Este lead está com você, sem cobrança, até 10/01, enquanto o cliente não escrever.',
      urgente: false,
    });
    expect(ficha('mantido', 0)).toBeNull();
  });

  it('visita, tipo desconhecido e sem prazo: nada', () => {
    expect(ficha('visita', DIA)).toBeNull();
    expect(ficha('tipo_novo', DIA)).toBeNull();
    expect(prazoDaFicha(null, AGORA)).toBeNull();
  });
});

describe('prazoDeDevolucao', () => {
  const prazo = (retomar: Lead['retomar']) => prazoDeDevolucao({ retomar }, AGORA);

  it.each([
    ['ia', 40 * MIN, 'Volta para a IA em 40 min'],
    ['supervisao', 3 * HORA, 'Vai à supervisão em 3 h'],
    // Sempre para baixo: o cartão não promete tempo que o corretor não tem.
    ['ia', 40 * MIN - 1000, 'Volta para a IA em 39 min'],
    ['ia', 3 * HORA - MIN, 'Volta para a IA em 2 h'],
    ['ia', 2 * DIA - MIN, 'Volta para a IA em 1 dia'],
    ['ia', MIN, 'Volta para a IA em 1 min'],
    ['ia', MIN - 1000, 'Volta para a IA em menos de 1 min'],
    ['supervisao', 1000, 'Vai à supervisão em menos de 1 min'],
    ['ia', 0, 'Voltando para a IA'],
    ['supervisao', -5 * MIN, 'Indo à supervisão'],
  ])('%s, daqui a %i ms: %s', (destino, ms, texto) => {
    expect(prazo({ desde: null, devolve_em: em(ms), destino })).toBe(texto);
  });

  it('sem prazo não há texto', () => {
    expect(prazo(null)).toBeNull();
    expect(prazo({ desde: em(-HORA), devolve_em: null, destino: null })).toBeNull();
  });
});

describe('textoDaJanela', () => {
  it.each([
    [{ aberta: false, fechaEm: null }, 'Janela fechada · só template'],
    [{ aberta: true, fechaEm: null }, 'Janela aberta'],
    [{ aberta: true, fechaEm: AGORA + 5 * HORA - MIN }, 'Janela aberta · fecha em 4 h'],
    [{ aberta: true, fechaEm: AGORA + 1000 }, 'Janela aberta · fecha em menos de 1 min'],
  ])('%j: %s', (janela, texto) => {
    expect(textoDaJanela(janela, AGORA)).toBe(texto);
  });
});

describe('oQueFazer', () => {
  it.each([
    ['responder', 'Responder'],
    ['primeiro_contato', 'Primeiro contato'],
    ['confirmar_visita', 'Confirmar visita'],
    ['remarcar_visita', 'Remarcar visita'],
    ['visita_passou', 'Visita vencida'],
    ['retomar_contato', 'Retomar contato'],
    ['visita_sem_data', 'Visita sem data'],
    ['lembrete', 'Lembrete'],
  ])('%s: %s', (motivo, texto) => {
    expect(oQueFazer({ motivo })).toBe(texto);
  });

  it('sem motivo não há o que fazer', () => {
    expect(oQueFazer({ motivo: null })).toBeNull();
  });
});

describe('datas', () => {
  it('dia e hora, sempre os de São Paulo', () => {
    expect(diaDoAno('2027-01-01T02:30:00Z')).toBe('31/12');
    expect(horaDoDia('2027-01-01T02:30:00Z')).toBe('23h30');
    expect(horaDoDia('2027-01-01T12:05:00Z')).toBe('9h05');
    expect(horaDoDia('2027-01-01T03:00:00Z')).toBe('0h');
  });

  it.each([
    ['2026-12-26T19:00:00Z', 'hoje, às 16h'],
    ['2026-12-30T17:00:00Z', 'quarta, 30/12, às 14h'],
    ['2026-12-27T02:30:00Z', 'hoje, às 23h30'],
  ])('por extenso, %s: %s', (quando, texto) => {
    expect(quandoPorExtenso(quando, AGORA)).toBe(texto);
  });

  it('tempoAte vale nos dois sentidos e arredonda como pedido', () => {
    expect(tempoAte(em(100 * MIN), AGORA)).toBe('2 h');
    expect(tempoAte(em(-100 * MIN), AGORA)).toBe('2 h');
    expect(tempoAte(em(100 * MIN), AGORA, Math.floor)).toBe('1 h');
  });

  it('a visita só vence no dia seguinte', () => {
    expect(visitaVenceu('2026-12-26T12:00:00Z', AGORA)).toBe(false);
    expect(visitaVenceu('2026-12-26T02:59:00Z', AGORA)).toBe(true);
  });

  it('a cobrança vence na hora; o prazo, já no último minuto', () => {
    expect(prazoVencido({ tipo: 'prazo', em: em(30000) }, AGORA)).toBe(true);
    expect(prazoVencido({ tipo: 'cobranca', em: em(30000) }, AGORA)).toBe(false);
    expect(prazoVencido({ tipo: 'cobranca', em: em(0) }, AGORA)).toBe(true);
    expect(prazoVencido({ tipo: 'visita', em: em(-DIA) }, AGORA)).toBe(false);
    expect(prazoVencido(null, AGORA)).toBe(false);
  });
});

describe('empreendimentoDe', () => {
  it.each([
    ['Vista Mar', 'Vista Mar'],
    [['Torre Azul', 'Vila'], 'Torre Azul, Vila'],
    [[], ''],
    [null, ''],
  ])('empreendimento %j: "%s"', (empreendimento, texto) => {
    expect(empreendimentoDe({ empreendimento })).toBe(texto);
  });

  // Em Vendidos o servidor lê o atributo como texto: a lista chega em JSON.
  it.each([
    ['["Torre Azul", "Vila"]', 'Torre Azul, Vila'],
    ['["Torre Azul"]', 'Torre Azul'],
    ['[]', ''],
    ['Torre Azul', 'Torre Azul'],
    ['[Breve] Torre Azul', '[Breve] Torre Azul'],
    ['"Torre Azul"', '"Torre Azul"'],
    ['123', '123'],
    [null, ''],
  ])('vendido com %j: "%s"', (empreendimento, texto) => {
    const vendido: Vendido = { display_id: 1, nome: 'Ana', empreendimento, vendido_em: em(0) };
    expect(empreendimentoDe(vendido)).toBe(texto);
  });
});

const LEAD: Lead = {
  id: 1,
  display_id: 42,
  coluna: 'precisam',
  subgrupo: null,
  motivo: 'responder',
  etapa: 'atendimento',
  negociacao: null,
  parado_em: null,
  nome: 'Maria Souza',
  empreendimento: 'Vista Mar',
  espera_desde: '2026-12-26T13:00:00Z',
  espera_resposta: true,
  supervisao_respondeu: false,
  adiado_ate: null,
  visita: null,
  visita_vencida: false,
  visita_atrasada: false,
  visita_sem_confirmacao: false,
  retomar: null,
  ultima_fala: { texto: 'Qual o valor da entrada?', de: 'lead', em: '2026-12-26T13:00:00Z' },
  com_ia_desde: null,
  pedido_pendente: null,
  pode_abrir: true,
  em_corrida: false,
  lembrete: null,
  atualizada_em: 1798297200.5,
};

const cartao = (extra: Partial<Lead> = {}, agora = AGORA) =>
  cartaoDoLead({ ...LEAD, ...extra }, agora);

describe('cartaoDoLead', () => {
  it('mostra nome, última fala, empreendimento, estado e o que fazer', () => {
    expect(cartao()).toEqual({
      nome: 'Maria Souza',
      fala: 'Qual o valor da entrada?',
      empreendimento: 'Vista Mar',
      prazo: null,
      estado: 'Espera há 2 h',
      tom: 'ambar',
      acao: 'Responder',
      semConfirmacao: null,
      visitaVencida: null,
      anotacao: null,
      lembrete: null,
      selo: null,
      rotulo: 'Maria Souza, Espera há 2 h, Responder',
    });
  });

  it.each([[null], [{ texto: null, de: 'lead', em: em(-HORA) }]])(
    'com última fala %j não há fala a mostrar',
    ultimaFala => {
      expect(cartao({ ultima_fala: ultimaFala }).fala).toBeNull();
    },
  );

  it('contato sem nome não escreve "null"', () => {
    expect(cartao({ nome: null })).toMatchObject({
      nome: '',
      rotulo: 'Espera há 2 h, Responder',
    });
  });

  it.each([
    ['precisam', 'ambar'],
    ['atendimento', 'ardosia'],
    ['visita', 'iris'],
    ['pos_visita', 'verde'],
    ['proposta', 'verde'],
    ['com_ia', 'azul'],
    ['parados', 'ardosia'],
    ['coluna_nova', 'ardosia'],
  ])('o tom de %s é %s', (coluna, tom) => {
    expect(cartao({ coluna }).tom).toBe(tom);
  });

  describe('lembrar depois', () => {
    const lembrado = (quando: string, extra: Partial<Lead> = {}) =>
      cartao({
        lembrete: {
          quando,
          nota: 'mandar a tabela',
          prazo: { tipo: 'prazo', em: '2026-12-28T17:00:00Z' },
        },
        motivo: null,
        espera_resposta: false,
        ...extra,
      });

    it('parado até a data, mostra as duas datas, sem a anotação', () => {
      const datas = 'Lembrar terça, 9h · Falar até segunda, 14h';

      expect(
        lembrado('2026-12-29T12:00:00Z', { coluna: 'parados', subgrupo: 'lembrar_depois' }),
      ).toMatchObject({
        lembrete: datas,
        anotacao: null,
        rotulo: `Maria Souza, Lembrar depois, ${datas}`,
      });
    });

    it('na data, o motivo é o lembrete, com a anotação', () => {
      expect(lembrado('2026-12-26T12:00:00Z', { motivo: 'lembrete' })).toMatchObject({
        anotacao: 'mandar a tabela',
        rotulo: 'Maria Souza, Em atendimento, Lembrete, mandar a tabela, Falar até segunda, 14h',
      });
    });
  });

  it.each(['descarte', 'adiamento', 'devolver_ia'])(
    'pedido de %s aparece como selo e no rótulo',
    pedido => {
      const { selo, rotulo } = cartao({ pedido_pendente: pedido });

      expect(selo).toBe('Aguardando a supervisão');
      expect(rotulo).toBe('Maria Souza, Espera há 2 h, Responder, Aguardando a supervisão');
    },
  );

  it('primeiro contato mostra há quanto tempo o lead aguarda e o que fazer', () => {
    expect(cartao({ motivo: 'primeiro_contato', espera_resposta: false }).rotulo).toBe(
      'Maria Souza, Aguarda contato há 2 h, Primeiro contato',
    );
  });

  it('lead com a IA diz há quanto tempo', () => {
    const comIa = { coluna: 'com_ia', motivo: null, com_ia_desde: em(-3 * DIA), pode_abrir: false };
    expect(cartao(comIa).rotulo).toBe('Maria Souza, Com a IA há 3 dias');
  });

  describe('prazo da vigia', () => {
    const PRAZO = {
      retomar: {
        desde: '2026-12-26T01:00:00Z',
        devolve_em: '2026-12-26T15:40:00Z',
        destino: 'ia',
      },
    };

    it('vem primeiro, sem esconder o estado e a ação nem mudar o tom', () => {
      expect(cartao(PRAZO)).toMatchObject({
        prazo: 'Volta para a IA em 40 min',
        estado: 'Espera há 2 h',
        tom: 'ambar',
        rotulo: 'Maria Souza, Volta para a IA em 40 min, Espera há 2 h, Responder',
      });
    });

    it('acompanha o relógio até vencer', () => {
      expect(cartao(PRAZO, AGORA + MIN).prazo).toBe('Volta para a IA em 39 min');
      expect(cartao(PRAZO, AGORA + 40 * MIN).prazo).toBe('Voltando para a IA');
    });

    it('retomar contato sem prazo fica no tom da coluna', () => {
      expect(
        cartao({
          motivo: 'retomar_contato',
          espera_desde: null,
          espera_resposta: false,
          retomar: { ...PRAZO.retomar, devolve_em: null, destino: null },
        }),
      ).toMatchObject({
        prazo: null,
        estado: 'Sem resposta sua há 14 h',
        tom: 'ambar',
        acao: 'Retomar contato',
      });
    });

    it('sem saber desde quando, não repete a ação', () => {
      expect(
        cartao({
          motivo: 'retomar_contato',
          espera_desde: null,
          retomar: { desde: null, devolve_em: null, destino: null },
        }),
      ).toMatchObject({ acao: null, rotulo: 'Maria Souza, Retomar contato' });
    });

    // A soneca nativa não encerra a vigia: a linha vem com `adiado_ate` e o prazo juntos.
    it('conversa adiada com o prazo correndo não se diz parada', () => {
      expect(
        cartao({
          ...PRAZO,
          motivo: 'retomar_contato',
          espera_desde: null,
          adiado_ate: '2026-12-30T15:00:00Z',
        }).rotulo,
      ).toBe('Maria Souza, Volta para a IA em 40 min, Sem resposta sua há 14 h, Retomar contato');
    });
  });

  describe('visita', () => {
    it('passada, com o lead à espera: responder mostra a espera', () => {
      expect(cartao({ visita: visitaEm('2026-12-17T15:00:00Z') }).rotulo).toBe(
        'Maria Souza, Espera há 2 h, Responder',
      );
    });

    it('vencida, com o lead à espera: vira selo, no cartão e no rótulo', () => {
      expect(
        cartao({ visita: visitaEm('2026-12-25T15:00:00Z'), visita_vencida: true }),
      ).toMatchObject({
        visitaVencida: 'Visita vencida',
        tom: 'ambar',
        rotulo: 'Maria Souza, Espera há 2 h, Visita vencida, Responder',
      });
    });

    it('vencida já como motivo: não repete', () => {
      expect(
        cartao({
          motivo: 'visita_passou',
          espera_desde: null,
          espera_resposta: false,
          visita: visitaEm('2026-12-25T15:00:00Z'),
          visita_vencida: true,
        }),
      ).toMatchObject({
        visitaVencida: null,
        rotulo: 'Maria Souza, Visita ontem 12h, Visita vencida',
      });
    });

    it('atrasada: em vermelho, com a mesma ação', () => {
      expect(
        cartao({
          motivo: 'visita_passou',
          espera_desde: null,
          visita: visitaEm('2026-12-17T15:00:00Z'),
          visita_atrasada: true,
        }),
      ).toMatchObject({ estado: 'Visita há 9 dias', tom: 'vermelho', acao: 'Visita vencida' });
    });

    const SEM_CONFIRMACAO = {
      coluna: 'visita',
      motivo: null,
      visita: visitaEm('2026-12-27T13:00:00Z'),
      visita_sem_confirmacao: true,
    };

    it('sem confirmação ao lead: avisa no cartão e no rótulo, sem vermelho', () => {
      expect(cartao(SEM_CONFIRMACAO)).toMatchObject({
        semConfirmacao: 'Sem confirmação',
        tom: 'iris',
        rotulo: 'Maria Souza, Visita amanhã 10h, Sem confirmação',
      });
    });

    it.each([
      ['confirmada', { visita_sem_confirmacao: false }],
      ['fora de Visita marcada', { coluna: 'precisam', motivo: 'responder' }],
    ])('%s: sem aviso de confirmação', (_, extra) => {
      const { semConfirmacao, rotulo } = cartao({ ...SEM_CONFIRMACAO, ...extra });
      expect(semConfirmacao).toBeNull();
      expect(rotulo).not.toContain('Sem confirmação');
    });
  });
});

describe('códigos que esta versão não conhece', () => {
  const PARADO = { espera_resposta: false, motivo: null };

  it.each<[string, Partial<Lead>, { estado: string; acao: string | null }]>([
    ['coluna', { ...PARADO, coluna: 'x_novo' }, { estado: 'Em atendimento', acao: null }],
    [
      'motivo',
      { espera_resposta: false, motivo: 'x_novo' },
      { estado: 'Em atendimento', acao: null },
    ],
    ['etapa', { ...PARADO, etapa: 'x_novo' }, { estado: '', acao: null }],
    [
      'negociacao',
      { ...PARADO, coluna: 'proposta', etapa: 'proposta', negociacao: 'x_novo' },
      { estado: 'Em negociação', acao: null },
    ],
    ['subgrupo', { ...PARADO, coluna: 'parados', subgrupo: 'x_novo' }, { estado: '', acao: null }],
    ['parados sem subgrupo', { ...PARADO, coluna: 'parados' }, { estado: '', acao: null }],
    [
      'destino',
      { retomar: { desde: null, devolve_em: em(HORA), destino: 'x_novo' } },
      { estado: 'Espera há 2 h', acao: 'Responder' },
    ],
    [
      'destino vencido',
      { retomar: { desde: null, devolve_em: em(-HORA), destino: 'x_novo' } },
      { estado: 'Espera há 2 h', acao: 'Responder' },
    ],
    [
      'prazo sem destino',
      { retomar: { desde: null, devolve_em: em(HORA), destino: null } },
      { estado: 'Espera há 2 h', acao: 'Responder' },
    ],
  ])('%s: texto neutro, sem chave nem código na tela', (_, extra, esperado) => {
    const resultado = cartao(extra);

    expect(resultado).toMatchObject({ ...esperado, prazo: null });
    expect(JSON.stringify(resultado)).not.toMatch(/ARQOS_LEADS|missing|x_novo/i);
  });

  it('nas funções soltas', () => {
    expect(nomeDaEtapa('x_novo')).toBe('');
    expect(oQueFazer({ motivo: 'x_novo' })).toBeNull();
  });
});

describe.each([
  ['""', ''],
  ['lixo', 'lixo'],
  ['null', null],
  ['undefined', undefined],
])('data inválida (%s) vale como ausente', (_, valor) => {
  const invalida = valor as string;
  const SEM_ESPERA = { espera_resposta: false, espera_desde: null, motivo: null };

  it('nas funções soltas', () => {
    expect(tempoAte(invalida, AGORA)).toBe('');
    expect(diaDoAno(invalida)).toBe('');
    expect(horaDoDia(invalida)).toBe('');
    expect(quandoPorExtenso(invalida, AGORA)).toBe('');
    expect(visitaVenceu(invalida, AGORA)).toBe(false);
    expect(textoDaJanela({ aberta: true, fechaEm: valor as never }, AGORA)).toBe('Janela aberta');
  });

  it.each(['prazo', 'cobranca', 'mantido'])('no prazo do tipo %s', tipo => {
    expect(prazoVencido({ tipo, em: invalida }, AGORA)).toBe(false);
    expect(prazoDaFicha({ tipo, em: invalida }, AGORA)).toBeNull();
  });

  it('no lembrete, sem deixar meia frase', () => {
    const linha = (quando: string, ate: string) =>
      linhaDoLembrete(
        { lembrete: { quando, nota: null, prazo: { tipo: 'prazo', em: ate } } },
        AGORA,
      );
    expect(linha(invalida, invalida)).toBeNull();
    expect(linha(em(2 * DIA), invalida)).toBe('Lembrar segunda, 12h');
    expect(linha(invalida, em(2 * DIA))).toBe('Falar até segunda, 12h');
  });

  it.each<[string, Partial<Lead>, string]>([
    [
      'adiado_ate',
      { coluna: 'parados', subgrupo: 'adiados', adiado_ate: invalida },
      'Em espera, sem data de volta',
    ],
    [
      'lancamento_ate',
      {
        coluna: 'parados',
        subgrupo: 'aguardando_lancamento',
        parado_em: 'aguardando_lancamento',
        lancamento_ate: invalida,
      },
      'Aguardando lançamento',
    ],
    ['com_ia_desde', { coluna: 'com_ia', motivo: null, com_ia_desde: invalida }, 'Com a IA'],
    [
      'retomar.desde',
      { motivo: 'retomar_contato', retomar: { desde: invalida, devolve_em: null, destino: null } },
      'Retomar contato',
    ],
    [
      'espera_desde do lead novo',
      { motivo: 'primeiro_contato', espera_desde: invalida },
      'Primeiro contato',
    ],
    ['espera_desde', { espera_desde: invalida }, 'Em atendimento'],
    ['visita', { ...SEM_ESPERA, visita: visitaEm(invalida) }, 'Em atendimento'],
    [
      'visita marcada',
      { ...SEM_ESPERA, coluna: 'visita', etapa: 'visita_marcada', visita: visitaEm(invalida) },
      'Visita marcada',
    ],
    [
      'visita atrasada',
      { ...SEM_ESPERA, visita: visitaEm(invalida), visita_atrasada: true },
      'Em atendimento',
    ],
    [
      'retomar.devolve_em',
      { retomar: { desde: null, devolve_em: invalida, destino: 'ia' } },
      'Espera há 2 h',
    ],
  ])('no cartão: %s', (_campo, extra, texto) => {
    const resultado = cartao(extra);
    expect(resultado).toMatchObject({ estado: texto, prazo: null });
    expect(JSON.stringify(resultado)).not.toMatch(/NaN|missing|1969/);
  });
});

describe('idiomas', () => {
  afterEach(() => {
    i18n.locale = 'pt_BR';
  });

  it('os textos têm as mesmas chaves nos dois', () => {
    const chaves = (valor: string | object, caminho = ''): string[] =>
      typeof valor === 'string'
        ? [caminho]
        : Object.entries(valor).flatMap(([chave, filho]) => chaves(filho, `${caminho}.${chave}`));

    expect(chaves(ptBR.ARQOS_LEADS).sort()).toEqual(chaves(en.ARQOS_LEADS).sort());
  });

  it('em inglês, com singular e plural', () => {
    i18n.locale = 'en';

    expect(cartao({ espera_desde: em(-DIA) }).estado).toBe('Waiting for 1 day');
    expect(cartao({ espera_desde: em(-3 * DIA) }).estado).toBe('Waiting for 3 days');
    expect(diaDoAno('2027-01-01T02:30:00Z')).toBe('12/31');
  });
});
