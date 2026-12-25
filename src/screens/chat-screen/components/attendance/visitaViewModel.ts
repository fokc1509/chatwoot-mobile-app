// Pure logic of the "Agendar visita" modal (port of cw-arqos
// AttendanceAgendarVisitaModal.vue). The backend (Followups::VisitaAgendada) is the
// source of truth for the validation; this only narrows the choices to what it accepts.

const HORA_INICIO = 9 * 60;
const HORA_FIM = 19 * 60;
const PASSO = 30;

const pad = (n: number): string => String(n).padStart(2, '0');

/** 09:00–19:00 in 30-minute steps. */
export const VISITA_HORARIOS: string[] = Array.from(
  { length: (HORA_FIM - HORA_INICIO) / PASSO + 1 },
  (_, i) => {
    const minutos = HORA_INICIO + i * PASSO;
    return `${pad(Math.floor(minutos / 60))}:${pad(minutos % 60)}`;
  },
);

/** Canonical names, sent verbatim to the backend. */
export const VISITA_EMPREENDIMENTOS = ['Vista Alta', 'BLVD Alti', 'Alameda'] as const;

/** Selectable window, in days from today. */
export const VISITA_DIAS = 180;

const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Real calendar day: Date.UTC rolls 2026-02-30 over, so the round trip differs. */
const isDataReal = (data: string): boolean => {
  if (!DATA_ISO.test(data)) return false;
  const [y, m, d] = data.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === data;
};

/** Today (YYYY-MM-DD) in America/Sao_Paulo, where every visit rule runs. */
export const hojeSP = (now: Date): string => {
  try {
    const hoje = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    // The en-CA shape comes from the device's locale data, so it is not guaranteed.
    if (DATA_ISO.test(hoje)) return hoje;
  } catch {
    // Runtime without the zone.
  }
  // São Paulo is a fixed UTC-3 (no DST).
  return new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
};

/** "sex, 25/12/2026" for a YYYY-MM-DD date; empty stays empty. */
export const visitaDataLabel = (value: string): string => {
  if (!value) return '';
  const [y, m, d] = value.split('-');
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return `${DIAS_SEMANA[date.getUTCDay()]}, ${d}/${m}/${y}`;
};

/** The next VISITA_DIAS days; UTC arithmetic, so the device time zone never matters. */
export const visitaDatas = (now: Date): { value: string; label: string }[] => {
  const [ano, mes, dia] = hojeSP(now).split('-').map(Number);
  return Array.from({ length: VISITA_DIAS }, (_, i) => {
    const value = new Date(Date.UTC(ano, mes - 1, dia + i)).toISOString().slice(0, 10);
    return { value, label: visitaDataLabel(value) };
  });
};

export interface VisitaFormState {
  data: string;
  hora: string;
  empreendimento: string;
}

export const EMPTY_VISITA_FORM: VisitaFormState = { data: '', hora: '', empreendimento: '' };

const canonicalEmpreendimento = (nome: unknown): string => {
  const alvo = String(nome || '')
    .trim()
    .toLowerCase();
  return VISITA_EMPREENDIMENTOS.find(e => e.toLowerCase() === alvo) ?? '';
};

/**
 * The broker's last confirmation (rescheduling) wins over the AI's pre-reservation.
 * A past or impossible date, an off-grid time or an unknown empreendimento is left to be picked.
 */
export const prefillVisita = (
  customAttributes: Record<string, unknown> | null | undefined,
  now: Date,
): VisitaFormState => {
  const fonte = (customAttributes?.visitaAgendada ||
    customAttributes?.visitaPreReserva ||
    {}) as Partial<Record<keyof VisitaFormState, unknown>>;
  const data = String(fonte.data || '');
  return {
    data: isDataReal(data) && data >= hojeSP(now) ? data : '',
    hora: VISITA_HORARIOS.find(h => h === fonte.hora) ?? '',
    empreendimento: canonicalEmpreendimento(fonte.empreendimento),
  };
};

export const visitaValid = (form: VisitaFormState): boolean =>
  !!form.data && !!form.hora && !!form.empreendimento;

/** `prefilling`: the refetch is in flight, so the form may still show a stale visit. */
export const visitaCanConfirm = (form: VisitaFormState, prefilling: boolean): boolean =>
  !prefilling && visitaValid(form);

/** The modal's form; `touched` protects it from a late prefill. */
export interface VisitaDraft {
  form: VisitaFormState;
  touched: boolean;
}

export type VisitaDraftAction =
  | { type: 'open'; initial: VisitaFormState }
  /** Prefill from the refetched conversation, after the modal opened. */
  | { type: 'seed'; initial: VisitaFormState }
  | { type: 'change'; field: keyof VisitaFormState; value: string }
  | { type: 'submit' };

export const visitaDraftReducer = (state: VisitaDraft, action: VisitaDraftAction): VisitaDraft => {
  switch (action.type) {
    case 'open':
      return { form: action.initial, touched: false };
    case 'seed':
      return state.touched ? state : { ...state, form: action.initial };
    case 'change':
      return { form: { ...state.form, [action.field]: action.value }, touched: true };
    case 'submit':
      return { ...state, touched: true };
  }
};

// Backend refusal codes (422 {error}) with a dedicated message.
const ERROR_KEYS = new Map([
  ['terminal', 'ATTENDANCE.AGENDAR_MODAL.ERRORS.TERMINAL'],
  ['linha_ia', 'ATTENDANCE.AGENDAR_MODAL.ERRORS.LINHA_IA'],
  ['formato', 'ATTENDANCE.AGENDAR_MODAL.ERRORS.FORMATO'],
  ['data_passada', 'ATTENDANCE.AGENDAR_MODAL.ERRORS.DATA_PASSADA'],
  ['fora_da_grade', 'ATTENDANCE.AGENDAR_MODAL.ERRORS.FORA_DA_GRADE'],
  ['empreendimento', 'ATTENDANCE.AGENDAR_MODAL.ERRORS.EMPREENDIMENTO'],
]);

/** i18n key of a refusal code; null means the caller falls back to the generic error. */
export const visitaErrorKey = (code: string | undefined): string | null =>
  ERROR_KEYS.get(code ?? '') ?? null;
