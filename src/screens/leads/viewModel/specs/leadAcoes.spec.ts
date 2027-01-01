import en from '@/i18n/en.json';
import ptBR from '@/i18n/pt_BR.json';
import i18n from '@/i18n';
import type { Lead } from '@/store/lead/leadTypes';

import { acoesDoLead } from '../leadAcoes';

const lead = (extra: Partial<Lead> = {}) =>
  ({
    coluna: 'atendimento',
    motivo: null,
    parado_em: null,
    espera_resposta: false,
    visita_vencida: false,
    lembrete: null,
    ...extra,
  }) as Lead;
const rotulos = (extra?: Partial<Lead>) =>
  acoesDoLead(lead(extra)).map(({ rotuloKey }) => i18n.t(rotuloKey));

const FIM = ['Passar à IA', 'Descartar'];
const PARAR = ['Manter lead', 'Aguardar lançamento'];

describe('acoesDoLead', () => {
  // The same cases, in the same order, as the web's LeadPanel.spec.js.
  it.each<[string, Partial<Lead>, string[]]>([
    ['em atendimento', {}, ['Agendar visita', 'Lembrar depois', ...PARAR, ...FIM]],
    [
      'esperando resposta, não para',
      { espera_resposta: true },
      ['Agendar visita', 'Lembrar depois', ...FIM],
    ],
    [
      'aguardando lançamento',
      { coluna: 'parados', parado_em: 'aguardando_lancamento' },
      ['Agendar visita', 'Retomar', 'Lembrar depois', ...FIM],
    ],
    [
      'visita vencida',
      { visita_vencida: true, motivo: 'visita_passou' },
      ['Voltar ao atendimento', 'Agendar visita', 'Lembrar depois', ...PARAR, ...FIM],
    ],
    [
      'visita vencida, esperando resposta',
      { visita_vencida: true, espera_resposta: true },
      ['Voltar ao atendimento', 'Agendar visita', 'Lembrar depois', ...FIM],
    ],
    [
      'visita sem data',
      { motivo: 'visita_sem_data' },
      ['Voltar ao atendimento', 'Agendar visita', 'Lembrar depois', ...PARAR, ...FIM],
    ],
    [
      'adiado',
      { coluna: 'parados', parado_em: 'adiados' },
      ['Reabrir', 'Agendar visita', 'Lembrar depois', ...FIM],
    ],
    [
      'adiado que o prazo tirou de Parados',
      { coluna: 'precisam', parado_em: 'adiados' },
      ['Reabrir', 'Agendar visita', 'Lembrar depois', ...FIM],
    ],
    [
      'adiado com visita vencida',
      { parado_em: 'adiados', visita_vencida: true },
      ['Reabrir', 'Voltar ao atendimento', 'Agendar visita', 'Lembrar depois', ...FIM],
    ],
    [
      'aguardando lançamento com visita vencida',
      { parado_em: 'aguardando_lancamento', visita_vencida: true },
      ['Voltar ao atendimento', 'Agendar visita', 'Retomar', 'Lembrar depois', ...FIM],
    ],
  ])('%s', (_, extra, esperados) => {
    expect(rotulos(extra)).toEqual(esperados);
  });

  it('com lembrete, oferece mudar', () => {
    const lembrete = { quando: '2026-12-31T12:00:00Z', nota: null, prazo: null };
    expect(rotulos({ lembrete })).toContain('Mudar lembrete');
    expect(rotulos({ lembrete })).not.toContain('Lembrar depois');
  });

  it('só descartar é marcada', () => {
    const marcadas = acoesDoLead(lead({ parado_em: 'adiados' })).filter(({ perigo }) => perigo);
    expect(marcadas.map(({ id }) => id)).toEqual(['discard']);
  });

  it('todo texto existe nas duas línguas', () => {
    const acoes = [
      ...acoesDoLead(lead({ visita_vencida: true })),
      ...acoesDoLead(lead({ parado_em: 'adiados', lembrete: {} as Lead['lembrete'] })),
      ...acoesDoLead(lead({ parado_em: 'aguardando_lancamento' })),
    ];
    for (const { rotuloKey } of acoes) {
      for (const textos of [ptBR, en]) {
        const texto = rotuloKey
          .split('.')
          .reduce<unknown>((no, parte) => (no as Record<string, unknown>)?.[parte], textos);
        expect([rotuloKey, typeof texto]).toEqual([rotuloKey, 'string']);
      }
    }
  });
});
