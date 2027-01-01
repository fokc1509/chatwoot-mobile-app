import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { join } from 'path';
import ts from 'typescript';

import i18n from '@/i18n';

import { dataLivre, depoisDoPrazo, limites, opcoesDeLembrete, quadroDoPrazo } from '../lembrete';

// Terça, 29/12/2026, 10h em São Paulo.
const MANHA = Date.parse('2026-12-29T13:00:00Z');
const opcoes = (agora: number) =>
  opcoesDeLembrete(agora).map(({ id, quando }) => [id, quando.toISOString()]);

describe('opcoesDeLembrete', () => {
  it('são as três, no horário de São Paulo', () => {
    expect(opcoes(MANHA)).toEqual([
      ['HOJE', '2026-12-29T18:00:00.000Z'],
      ['AMANHA', '2026-12-30T12:00:00.000Z'],
      ['TRES_DIAS', '2027-01-01T12:00:00.000Z'],
    ]);
  });

  it.each([
    ['2026-12-29T17:00:00Z', ['HOJE', 'AMANHA', 'TRES_DIAS']],
    ['2026-12-29T17:00:01Z', ['AMANHA', 'TRES_DIAS']],
  ])('às %s, oferece %j', (agora, ids) => {
    expect(opcoes(Date.parse(agora)).map(([id]) => id)).toEqual(ids);
  });

  it('conta os dias de São Paulo: 23h30 do dia 31 já é dia 1º em UTC', () => {
    expect(opcoes(Date.parse('2027-01-01T02:30:00Z'))).toEqual([
      ['AMANHA', '2027-01-01T12:00:00.000Z'],
      ['TRES_DIAS', '2027-01-03T12:00:00.000Z'],
    ]);
  });
});

it('os limites vão de agora às 23h59 do 90º dia', () => {
  expect(limites(MANHA)).toEqual({
    min: new Date(MANHA),
    max: new Date('2027-03-30T02:59:00.000Z'),
  });
});

describe('dataLivre', () => {
  const gravada = (valor: string) => dataLivre(new Date(valor), MANHA)?.toISOString();

  it.each([
    ['2026-12-29T12:59:00Z'],
    ['2026-12-29T13:00:00Z'],
    // O minuto de agora: o seletor não escolhe os segundos.
    ['2026-12-29T13:00:59Z'],
    ['2027-03-30T12:00:00Z'],
    ['2027-03-30T03:00:00Z'],
  ])('recusa %s: no passado ou além do limite', valor => {
    expect(gravada(valor)).toBeUndefined();
  });

  it.each([
    ['2026-12-29T13:01:20.500Z', '2026-12-29T13:01:00.000Z'],
    ['2027-01-05T12:00:00Z', '2027-01-05T12:00:00.000Z'],
    ['2027-03-30T02:59:30Z', '2027-03-30T02:59:00.000Z'],
  ])('aceita %s, no minuto que a tela mostra', (valor, esperado) => {
    expect(gravada(valor)).toBe(esperado);
  });

  it('sem escolha não há data', () => {
    expect(dataLivre(null, MANHA)).toBeNull();
  });
});

describe('depoisDoPrazo', () => {
  const em = '2026-12-30T17:00:00Z';
  const depois = new Date('2026-12-30T17:01:00Z');

  it.each(['prazo', 'cobranca'])('%s: só a data que passa dele', tipo => {
    expect(depoisDoPrazo(depois, { tipo, em })).toBe(true);
    expect(depoisDoPrazo(new Date(em), { tipo, em })).toBe(false);
  });

  it('sem data, sem prazo ou com prazo de outro tipo, não há o que passar', () => {
    expect(depoisDoPrazo(null, { tipo: 'prazo', em })).toBe(false);
    expect(depoisDoPrazo(depois, null)).toBe(false);
    for (const tipo of ['visita', 'mantido', 'tipo_novo']) {
      expect(depoisDoPrazo(depois, { tipo, em })).toBe(false);
    }
    expect(depoisDoPrazo(depois, { tipo: 'prazo', em: 'lixo' })).toBe(false);
  });
});

describe('quadroDoPrazo', () => {
  it.each([
    [
      { tipo: 'prazo', em: '2026-12-30T17:00:00Z' },
      {
        titulo: 'Você tem até quarta, 30/12, às 14h para falar com este cliente.',
        texto:
          'Depois disso, você terá que responder a uma cobrança obrigatória: falar com o cliente, manter o lead ou liberá-lo. Sem resposta, o lead pode sair da sua carteira.',
        tom: 'ambar',
      },
    ],
    [
      { tipo: 'cobranca', em: '2026-12-29T19:00:00Z' },
      {
        texto:
          'Este lead já tem uma cobrança aberta. Responda até hoje, às 16h, para não perdê-lo.',
        tom: 'ambar',
      },
    ],
    [
      { tipo: 'visita', em: '2027-01-02T13:00:00Z' },
      {
        texto:
          'Este lead tem visita marcada para sábado, 02/01, às 10h. Não haverá cobrança antes dela, a menos que o cliente escreva e fique sem resposta.',
        tom: 'ardosia',
      },
    ],
    [
      { tipo: 'mantido', em: '2027-01-13T13:00:00Z' },
      {
        texto: 'Este lead está com você, sem cobrança, até 13/01, enquanto o cliente não escrever.',
        tom: 'ardosia',
      },
    ],
  ])('diz a situação: %j', (prazo, quadro) => {
    expect(quadroDoPrazo(prazo, MANHA)).toEqual(quadro);
  });

  it('prazo vencido: sem hora, que o servidor não sabe qual foi', () => {
    // O servidor responde a hora dele, até um minuto à frente do aparelho.
    expect(quadroDoPrazo({ tipo: 'prazo', em: '2026-12-29T13:00:59Z' }, MANHA)).toEqual({
      titulo: 'O prazo para falar com o lead venceu.',
      texto:
        'A cobrança obrigatória pode abrir a qualquer momento: fale com o cliente, mantenha o lead ou libere-o. Sem resposta, o lead pode sair da sua carteira.',
      tom: 'ambar',
    });
  });

  it('cobrança vencida: a hora real, no passado', () => {
    expect(quadroDoPrazo({ tipo: 'cobranca', em: '2026-12-29T12:50:00Z' }, MANHA)).toEqual({
      titulo: 'O prazo para falar com o lead venceu hoje, às 9h50.',
      texto:
        'O lead pode sair da sua carteira a qualquer momento: fale com o cliente, mantenha o lead ou libere-o.',
      tom: 'ambar',
    });
  });

  it.each([
    null,
    { tipo: 'tipo_novo', em: '2026-12-30T17:00:00Z' },
    { tipo: 'prazo', em: 'lixo' },
    { tipo: 'mantido', em: null as unknown as string },
  ])('sem prazo que se possa dizer, não há quadro: %j', prazo => {
    expect(quadroDoPrazo(prazo, MANHA)).toBeNull();
  });

  it('tem os textos em inglês', () => {
    i18n.locale = 'en';
    try {
      const quadro = quadroDoPrazo({ tipo: 'prazo', em: '2026-12-30T17:00:00Z' }, MANHA);
      expect(quadro?.titulo).toBe(
        'You have until Wednesday, 12/30, at 14:00 to talk to this client.',
      );
    } finally {
      i18n.locale = 'pt_BR';
    }
  });
});

// Jest cannot change the zone of its own process, so the modules run in another one.
it.each([
  ['Asia/Tokyo', -540],
  ['America/Los_Angeles', 480],
])('em um aparelho em %s, os horários seguem os de São Paulo', (zone, offset) => {
  const modulo = (arquivo: string) => {
    const { outputText } = ts.transpileModule(readFileSync(join(__dirname, arquivo), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    });
    return `((exports, require) => { ${outputText}; return exports; })`;
  };
  const script = `
    const saoPaulo = ${modulo('../../../../utils/saoPaulo.ts')}({}, () => ({}));
    const lembrete = ${modulo('../lembrete.ts')}({}, nome => (nome.endsWith('saoPaulo') ? saoPaulo : {}));
    console.log(JSON.stringify([
      new Date(${MANHA}).getTimezoneOffset(),
      lembrete.opcoesDeLembrete(${MANHA}).map(({ quando }) => quando),
      lembrete.limites(${MANHA}),
    ]));`;
  const output = execFileSync(process.execPath, ['-e', script], {
    env: { ...process.env, TZ: zone },
    encoding: 'utf8',
  });

  expect(JSON.parse(output)).toEqual([
    offset,
    ['2026-12-29T18:00:00.000Z', '2026-12-30T12:00:00.000Z', '2027-01-01T12:00:00.000Z'],
    { min: '2026-12-29T13:00:00.000Z', max: '2027-03-30T02:59:00.000Z' },
  ]);
});
