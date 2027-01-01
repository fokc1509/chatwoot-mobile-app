import type { Lead } from '../leadTypes';
import { sortLeads } from '../leadOrder';

const [CEDO, MEIO, TARDE] = [
  '2026-12-20T10:00:00Z',
  '2026-12-21T09:00:00Z',
  '2026-12-22T08:00:00Z',
];

const lead = (display_id: number, extra: object = {}) =>
  ({
    display_id,
    espera_desde: null,
    adiado_ate: null,
    visita: null,
    ultima_fala: null,
    ...extra,
  }) as Lead;

const ids = (coluna: string, leads: Lead[]) =>
  sortLeads(coluna, leads).map(({ display_id }) => display_id);

it.each<[string, string, (valor: string | null) => object]>([
  ['precisam', 'a espera', valor => ({ espera_desde: valor })],
  ['visita', 'a visita', valor => ({ visita: valor && { quando: valor } })],
  ['parados', 'o adiamento', valor => ({ adiado_ate: valor })],
  [
    'parados',
    'o lembrete',
    valor => (valor ? { subgrupo: 'lembrar_depois', lembrete: { quando: valor } } : {}),
  ],
  [
    'precisam',
    'o lembrete',
    valor => (valor ? { motivo: 'lembrete', lembrete: { quando: valor } } : {}),
  ],
])('%s, %s: earliest first, without a time last', (coluna, _, campo) => {
  const leads = [
    lead(1, campo(null)),
    lead(2, campo(TARDE)),
    lead(3, campo(CEDO)),
    lead(4, campo(MEIO)),
  ];

  expect(ids(coluna, leads)).toEqual([3, 4, 2, 1]);
});

it('precisam: nearest deadline first, then the wait, which in retomar_contato is the silence', () => {
  const retomar = (desde: string | null, devolve_em: string | null = null) => ({
    desde,
    devolve_em,
    destino: devolve_em && 'ia',
  });
  const semPrazo = (desde: string | null) => ({
    motivo: 'retomar_contato',
    retomar: retomar(desde),
  });

  expect(
    ids('precisam', [
      lead(1, semPrazo(null)),
      lead(2, { motivo: 'responder', espera_desde: TARDE }),
      lead(3, semPrazo(MEIO)),
      lead(4, { motivo: 'responder', espera_desde: CEDO }),
      lead(5, { retomar: retomar(CEDO, TARDE) }),
      lead(6, { motivo: 'responder', espera_desde: TARDE, retomar: retomar(TARDE, MEIO) }),
    ]),
  ).toEqual([6, 5, 4, 3, 2, 1]);
});

it('precisam: deadline, then late visits from the oldest, then the wait', () => {
  const atrasada = (quando: string, extra: object = {}) => ({
    motivo: 'visita_passou',
    visita: { quando },
    visita_atrasada: true,
    ...extra,
  });
  const comPrazo = (devolve_em: string) => ({
    retomar: { desde: CEDO, devolve_em, destino: 'ia' },
  });

  expect(
    ids('precisam', [
      lead(1, { motivo: 'responder', espera_desde: CEDO }),
      lead(2, { motivo: 'visita_passou', visita: { quando: CEDO }, visita_atrasada: false }),
      lead(3, atrasada(TARDE)),
      lead(5, atrasada(MEIO)),
      lead(4, atrasada(MEIO)),
      lead(6, atrasada(CEDO, comPrazo(TARDE))),
      lead(7, { motivo: 'responder', ...comPrazo(MEIO) }),
    ]),
  ).toEqual([7, 6, 4, 5, 3, 1, 2]);
});

// `constructor` exists in every object: a lookup by key alone would take it for a known group.
it.each(['atendimento', 'pos_visita', 'proposta', 'com_ia', 'grupo_novo', 'constructor'])(
  '%s: most recent message first, without one last',
  coluna => {
    const leads = [
      lead(1),
      lead(2, { ultima_fala: { em: CEDO } }),
      lead(3, { ultima_fala: { em: TARDE } }),
      lead(4, { ultima_fala: { em: MEIO } }),
    ];

    expect(ids(coluna, leads)).toEqual([3, 4, 2, 1]);
  },
);

it('parados: postponed by the nearest return, then the others by the most recent message', () => {
  const fala = (em: string) => ({ ultima_fala: { em } });

  expect(
    ids('parados', [
      lead(1, { subgrupo: 'fora_chatwoot' }),
      lead(2, { subgrupo: 'aguardando_lancamento', ...fala(CEDO) }),
      lead(3, { subgrupo: 'adiados', adiado_ate: TARDE }),
      lead(4, { subgrupo: 'fora_chatwoot', ...fala(TARDE) }),
      lead(5, { subgrupo: 'adiados', adiado_ate: CEDO, ...fala(CEDO) }),
      lead(6, { subgrupo: 'aguardando_lancamento', ...fala(MEIO) }),
    ]),
  ).toEqual([5, 3, 4, 6, 2, 1]);
});

it.each([
  'precisam',
  'atendimento',
  'visita',
  'pos_visita',
  'proposta',
  'com_ia',
  'parados',
  'grupo_novo',
])('%s: display_id breaks ties, whatever the order received', coluna => {
  const iguais = {
    espera_desde: CEDO,
    adiado_ate: CEDO,
    visita: { quando: CEDO },
    ultima_fala: { em: CEDO },
  };

  expect(
    ids(coluna, [lead(12), lead(3, iguais), lead(11), lead(1, iguais), lead(2, iguais)]),
  ).toEqual([1, 2, 3, 11, 12]);
});

it('takes a reminder reason without the reminder as a lead without a time', () => {
  expect(
    ids('precisam', [
      lead(1, { motivo: 'lembrete', lembrete: null }),
      lead(2, { espera_desde: CEDO }),
    ]),
  ).toEqual([2, 1]);
  expect(
    ids('parados', [
      lead(1, { subgrupo: 'lembrar_depois', lembrete: null }),
      lead(2, { adiado_ate: CEDO }),
    ]),
  ).toEqual([2, 1]);
});

it('leaves the received list as it was', () => {
  const leads = Object.freeze([lead(2), lead(1)]) as Lead[];

  expect(ids('atendimento', leads)).toEqual([1, 2]);
  expect(leads.map(({ display_id }) => display_id)).toEqual([2, 1]);
});
