import {
  EMPTY_VISITA_FORM,
  VISITA_DIAS,
  VISITA_EMPREENDIMENTOS,
  VISITA_HORARIOS,
  hojeSP,
  prefillVisita,
  visitaCanConfirm,
  visitaDataLabel,
  visitaDatas,
  visitaDraftReducer,
  visitaErrorKey,
  visitaValid,
} from '../visitaViewModel';

// 22:30 of the 25th in São Paulo, already the 26th in UTC.
const NIGHT_SP = new Date('2026-12-26T01:30:00Z');
const NOON_SP = new Date('2026-12-25T15:00:00Z');

describe('visit options', () => {
  it('offers 09:00 to 19:00 in 30-minute steps', () => {
    expect(VISITA_HORARIOS).toHaveLength(21);
    expect(VISITA_HORARIOS[0]).toBe('09:00');
    expect(VISITA_HORARIOS[1]).toBe('09:30');
    expect(VISITA_HORARIOS[20]).toBe('19:00');
  });

  it('offers the canonical empreendimento names', () => {
    expect(VISITA_EMPREENDIMENTOS).toEqual(['Vista Alta', 'BLVD Alti', 'Alameda']);
  });
});

describe('hojeSP', () => {
  afterEach(() => jest.restoreAllMocks());

  it('returns the São Paulo day, not the UTC one', () => {
    expect(hojeSP(NIGHT_SP)).toBe('2026-12-25');
    expect(hojeSP(NOON_SP)).toBe('2026-12-25');
  });

  it('falls back to UTC-3 when the runtime lacks the time zone', () => {
    jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
      throw new RangeError('Invalid time zone');
    });
    expect(hojeSP(NIGHT_SP)).toBe('2026-12-25');
    expect(hojeSP(new Date('2026-12-26T03:00:00Z'))).toBe('2026-12-26');
  });

  it('falls back to UTC-3 when the locale data formats another shape', () => {
    jest
      .spyOn(Intl, 'DateTimeFormat')
      .mockImplementation(() => ({ format: () => '12/25/2026' }) as unknown as Intl.DateTimeFormat);
    expect(hojeSP(NIGHT_SP)).toBe('2026-12-25');
    expect(visitaDatas(NIGHT_SP)[0].value).toBe('2026-12-25');
    expect(prefillVisita({ visitaPreReserva: { data: '2026-12-01' } }, NIGHT_SP).data).toBe('');
  });

  it('ignores the zone table of the device, which may still have the DST abolished in 2019', () => {
    // 23:30 of the 25th in São Paulo; with DST it would be 00:30 of the 26th.
    const lastHour = new Date('2026-12-26T02:30:00Z');
    jest
      .spyOn(Intl, 'DateTimeFormat')
      .mockImplementation(() => ({ format: () => '2026-12-26' }) as unknown as Intl.DateTimeFormat);
    expect(hojeSP(lastHour)).toBe('2026-12-25');
    expect(visitaDatas(lastHour)[0].value).toBe('2026-12-25');
  });
});

describe('visitaDatas', () => {
  it('lists the next 180 days from today in São Paulo', () => {
    const datas = visitaDatas(NIGHT_SP);
    expect(VISITA_DIAS).toBe(180);
    expect(datas).toHaveLength(180);
    expect(datas[0]).toEqual({ value: '2026-12-25', label: 'sex, 25/12/2026' });
    expect(datas[1]).toEqual({ value: '2026-12-26', label: 'sáb, 26/12/2026' });
    expect(datas[7].value).toBe('2027-01-01');
    expect(datas[179].value).toBe('2027-06-22');
  });
});

describe('visitaDataLabel', () => {
  it('formats any date like the list, even beyond it, and nothing when empty', () => {
    const [today] = visitaDatas(NIGHT_SP);
    expect(visitaDataLabel(today.value)).toBe(today.label);
    expect(visitaDataLabel('2027-09-30')).toBe('qui, 30/09/2027');
    expect(visitaDataLabel('')).toBe('');
  });
});

describe('visitaDraftReducer', () => {
  const stored = { data: '2026-12-28', hora: '09:00', empreendimento: 'Vista Alta' };
  const refetched = { ...stored, hora: '15:00' };
  const opened = visitaDraftReducer(
    { form: refetched, touched: true },
    { type: 'open', initial: stored },
  );

  it('open discards the previous draft', () => {
    expect(opened).toEqual({ form: stored, touched: false });
  });

  it('seed replaces an untouched draft', () => {
    expect(visitaDraftReducer(opened, { type: 'seed', initial: refetched }).form).toEqual(
      refetched,
    );
  });

  it('change sets one field and later seeds are ignored', () => {
    const changed = visitaDraftReducer(opened, { type: 'change', field: 'hora', value: '10:30' });
    expect(changed.form).toEqual({ ...stored, hora: '10:30' });
    expect(visitaDraftReducer(changed, { type: 'seed', initial: refetched })).toBe(changed);
  });

  it('submit keeps what the agent confirmed: later seeds are ignored', () => {
    const submitted = visitaDraftReducer(opened, { type: 'submit' });
    expect(submitted.form).toEqual(stored);
    expect(visitaDraftReducer(submitted, { type: 'seed', initial: refetched })).toBe(submitted);
  });
});

describe('prefillVisita', () => {
  const preReserva = { data: '2026-12-28', hora: '09:00', empreendimento: 'Vista Alta' };

  it('prefers the confirmed visit and canonicalizes the empreendimento', () => {
    const attributes = {
      visitaAgendada: { data: '2026-12-30', hora: '10:30', empreendimento: 'alameda' },
      visitaPreReserva: preReserva,
    };
    expect(prefillVisita(attributes, NOON_SP)).toEqual({
      data: '2026-12-30',
      hora: '10:30',
      empreendimento: 'Alameda',
    });
  });

  it('uses the pre-reservation when there is no confirmed visit', () => {
    expect(prefillVisita({ visitaPreReserva: preReserva }, NOON_SP)).toEqual(preReserva);
  });

  it('drops a past date, an off-grid time and an unknown empreendimento', () => {
    const attributes = {
      visitaPreReserva: { data: '2026-12-01', hora: '08:30', empreendimento: 'Outro' },
    };
    expect(prefillVisita(attributes, NOON_SP)).toEqual(EMPTY_VISITA_FORM);
  });

  it.each(['19:30', '10:15'])('drops the off-grid time %s and keeps the rest', hora => {
    expect(prefillVisita({ visitaPreReserva: { ...preReserva, hora } }, NOON_SP)).toEqual({
      ...preReserva,
      hora: '',
    });
  });

  it('drops a malformed date and keeps today', () => {
    const dataFor = (data: string) =>
      prefillVisita({ visitaPreReserva: { ...preReserva, data } }, NOON_SP).data;
    expect(dataFor('30/12/2026')).toBe('');
    expect(dataFor('2026-12-25')).toBe('2026-12-25');
  });

  it.each([
    ['2026-12-45', ''],
    ['2026-02-30', ''],
    ['2027-02-30', ''],
    ['2026-13-01', ''],
    ['2028-02-29', '2028-02-29'],
  ])('prefills only real calendar dates: %s -> "%s"', (data, expected) => {
    expect(prefillVisita({ visitaPreReserva: { ...preReserva, data } }, NOON_SP)).toEqual({
      ...preReserva,
      data: expected,
    });
  });

  it.each([
    [null],
    [undefined],
    [{}],
    [{ visitaAgendada: 'x' }],
    [{ visitaAgendada: { data: 5 } }],
  ])('returns the empty form for %j', attributes => {
    expect(prefillVisita(attributes, NOON_SP)).toEqual(EMPTY_VISITA_FORM);
  });
});

describe('visitaValid', () => {
  const full = { data: '2026-12-30', hora: '10:30', empreendimento: 'Alameda' };

  it('needs the three fields', () => {
    expect(visitaValid(full)).toBe(true);
    expect(visitaValid({ ...full, data: '' })).toBe(false);
    expect(visitaValid({ ...full, hora: '' })).toBe(false);
    expect(visitaValid({ ...full, empreendimento: '' })).toBe(false);
    expect(visitaValid(EMPTY_VISITA_FORM)).toBe(false);
  });
});

describe('visitaCanConfirm', () => {
  const full = { data: '2026-12-30', hora: '10:30', empreendimento: 'Alameda' };

  it('holds a complete form while the prefill is being refreshed', () => {
    expect(visitaCanConfirm(full, true)).toBe(false);
    expect(visitaCanConfirm(full, false)).toBe(true);
  });

  it('still needs the three fields after the refresh', () => {
    expect(visitaCanConfirm({ ...full, hora: '' }, false)).toBe(false);
    expect(visitaCanConfirm(EMPTY_VISITA_FORM, true)).toBe(false);
  });
});

describe('visitaErrorKey', () => {
  it.each([
    ['terminal', 'TERMINAL'],
    ['linha_ia', 'LINHA_IA'],
    ['formato', 'FORMATO'],
    ['data_passada', 'DATA_PASSADA'],
    ['fora_da_grade', 'FORA_DA_GRADE'],
    ['empreendimento', 'EMPREENDIMENTO'],
  ])('maps %s', (code, key) => {
    expect(visitaErrorKey(code)).toBe(`ATTENDANCE.AGENDAR_MODAL.ERRORS.${key}`);
  });

  it.each(['nao_sei', undefined, 'toString'])('returns null for %s', code => {
    expect(visitaErrorKey(code)).toBeNull();
  });
});
