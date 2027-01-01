import I18n from '@/i18n';
import { narrowAttendanceError, type AttendanceError } from '@/store/attendance/attendanceActions';
import {
  ADIAR_MOTIVO_MIN,
  DISCARD_MOTIVOS,
  buildAdiarBody,
  buildAgendarBody,
  buildAguardarBody,
  buildDiscardBody,
  buildEncerrarBody,
  buildRetomarBody,
  buildSwitchToIaBody,
  isMachineCode,
  parseMotivoMin,
} from '@/store/attendance/attendanceRules';
import type {
  AttendanceActionBody,
  AttendanceActionResult,
  AttendanceStatus,
  DiscardBucket,
  MessageOptionItem,
  OptionFlow,
} from '@/store/attendance/attendanceTypes';
import type { Lead } from '@/store/lead/leadTypes';
import { isCanceledError } from '@/utils/httpUtils';
import {
  EMPTY_VISITA_FORM,
  VISITA_EMPREENDIMENTOS,
  visitaErrorKey,
  visitaValid,
  type VisitaFormState,
} from './visitaViewModel';

// Pure logic of the attendance flow host (port of cw-arqos AttendanceFlowHost.vue,
// AttendanceDiscardModal.vue and AttendanceAdiarModal.vue). The components only render
// this state and wire it to Redux.

/** A flow the host can open (`direct` clicks never reach it). */
export type AttendanceFlow = Exclude<OptionFlow, 'direct'>;

export interface AttendanceFlowContext {
  conversationId: number;
  /** Set when the flow came from a follow-up button: replayed after the action. */
  replayClick?: { item: MessageOptionItem; messageId: number };
  /** Called once, when the action is accepted. `pedido`: the discard was only asked for. */
  onDone?: (feito: { pedido: boolean }) => void;
  /** True while the action is being sent; false once it is over, after `onDone`. */
  onSending?: (sending: boolean) => void;
}

// ---- Discard form (two steps: bucket, then motivo) ----

export type DiscardMotivoKey = (typeof DISCARD_MOTIVOS)[number]['key'] | 'OUTRO';

export interface DiscardFormState {
  step: 1 | 2;
  bucket: DiscardBucket | null;
  motivoKey: DiscardMotivoKey | null;
  outroText: string;
}

export const INITIAL_DISCARD_FORM: DiscardFormState = {
  step: 1,
  bucket: null,
  motivoKey: null,
  outroText: '',
};

export const DISCARD_MOTIVO_KEYS: DiscardMotivoKey[] = [
  ...DISCARD_MOTIVOS.map(m => m.key),
  'OUTRO',
];

// Re-picking a bucket restarts step 2 clean (web: a leftover motivo must not leak).
export const discardPickBucket = (
  state: DiscardFormState,
  bucket: DiscardBucket,
): DiscardFormState => ({ ...state, step: 2, bucket, motivoKey: null, outroText: '' });

export const discardGoBack = (state: DiscardFormState): DiscardFormState => ({
  ...state,
  step: 1,
});

/** Canonical pt-BR value, or the trimmed free text for "Outro" (never a sentinel). */
export const resolveDiscardMotivo = (state: DiscardFormState): string | null => {
  if (!state.motivoKey) return null;
  if (state.motivoKey === 'OUTRO') return state.outroText.trim() || null;
  return DISCARD_MOTIVOS.find(m => m.key === state.motivoKey)?.value ?? null;
};

export const discardStepValid = (step: 1 | 2, state: DiscardFormState): boolean => {
  if (step === 1) return state.bucket !== null;
  return state.bucket !== null && resolveDiscardMotivo(state) !== null;
};

/** Request copy when the user cannot discard directly, and on the legacy `aprovar` path. */
export const isDiscardRequestMode = (flow: AttendanceFlow, canDirect: boolean): boolean =>
  flow === 'discard_request_legacy' || !canDirect;

// ---- Adiar ----

export const adiarValid = (motivo: string, minimo = ADIAR_MOTIVO_MIN): boolean =>
  motivo.trim().length >= minimo;

/** Lines of the rule of keeping the lead; none until the server tells it. */
export const linhasDaRegra = (regra: ActiveFlow['regra']): string[] => {
  if (!regra) return [];
  const { pedido } = regra;
  const keys = pedido ? ['PEDIDO', 'PEDIDO_APROVADO'] : ['GARANTIA', 'GARANTIA_CLIENTE'];
  return keys.map(key => I18n.t(`ATTENDANCE.MANTER_MODAL.${key}`, { pedido }));
};

// ---- Submit ----

export interface FlowInput {
  discard?: DiscardFormState;
  adiarMotivo?: string;
  aguardarMotivo?: string;
  /** Asked only in the new interface; empty while none was chosen. */
  aguardarEmpreendimento?: string;
  visita?: VisitaFormState;
}

const isDiscardFlow = (flow: AttendanceFlow) =>
  flow === 'discard' || flow === 'discard_request_legacy';

export const flowInputValid = (
  flow: AttendanceFlow,
  input: FlowInput,
  minimo = ADIAR_MOTIVO_MIN,
): boolean => {
  if (isDiscardFlow(flow)) {
    return !!input.discard && input.discard.step === 2 && discardStepValid(2, input.discard);
  }
  if (flow === 'adiar') return adiarValid(input.adiarMotivo ?? '', minimo);
  // Same minimum as adiar (web: one motivo modal serves both).
  if (flow === 'aguardar') {
    return input.aguardarEmpreendimento !== '' && adiarValid(input.aguardarMotivo ?? '', minimo);
  }
  if (flow === 'agendar') return !!input.visita && visitaValid(input.visita);
  return true;
};

/** Body for attendance_action; null for `enviar_msg`, which only replays the click. */
export const flowActionBody = (
  flow: AttendanceFlow,
  input: FlowInput,
  canDirect: boolean,
): AttendanceActionBody | null => {
  switch (flow) {
    case 'discard':
    case 'discard_request_legacy': {
      const form = input.discard ?? INITIAL_DISCARD_FORM;
      return buildDiscardBody({
        bucket: form.bucket as DiscardBucket,
        motivo: resolveDiscardMotivo(form) ?? '',
        direct: canDirect,
        suggest: flow === 'discard_request_legacy',
      });
    }
    case 'adiar':
      return buildAdiarBody((input.adiarMotivo ?? '').trim());
    case 'ia':
      return buildSwitchToIaBody();
    case 'enviar_msg':
      return null;
    case 'agendar':
      return buildAgendarBody(input.visita ?? EMPTY_VISITA_FORM);
    case 'aguardar':
      return buildAguardarBody((input.aguardarMotivo ?? '').trim(), input.aguardarEmpreendimento);
    case 'retomar':
      return buildRetomarBody();
    case 'encerrar':
      return buildEncerrarBody();
  }
};

const SUCCESS_KEYS: Record<string, string> = {
  discard: 'ATTENDANCE.DISCARD_MODAL.SUCCESS',
  request_discard: 'ATTENDANCE.DISCARD_MODAL.REQUEST_SUCCESS',
  suggest_discard: 'ATTENDANCE.DISCARD_MODAL.SUGGEST_SUCCESS',
  switch_to_ia: 'ATTENDANCE.IA_CONFIRM.SUCCESS',
  vigia_adiar: 'ATTENDANCE.ADIAR_MODAL.SUCCESS',
  enviar_msg: 'ATTENDANCE.ENVIAR_MSG_CONFIRM.SUCCESS',
  agendar_visita: 'ATTENDANCE.AGENDAR_MODAL.SUCCESS',
  aguardar_lancamento: 'ATTENDANCE.AGUARDAR_MODAL.SUCCESS',
  retomar_atendimento: 'ATTENDANCE.RETOMAR_CONFIRM.SUCCESS',
  encerrar_visita: 'ATTENDANCE.ENCERRAR_VISITA_CONFIRM.SUCCESS',
};

export const successMessageKey = (
  flow: AttendanceFlow,
  body: AttendanceActionBody | null,
  /** Keeping the lead (vigia_adiar) may only have asked the supervision for it. */
  pedidoEnviado = false,
): string =>
  pedidoEnviado && body?.action_type === 'vigia_adiar'
    ? 'ATTENDANCE.ADIAR_MODAL.PEDIDO_ENVIADO'
    : (SUCCESS_KEYS[body?.action_type ?? flow] ?? SUCCESS_KEYS.enviar_msg);

// What happened to the message that confirms the visit, when the broker must know.
const CONFIRMACAO_KEYS = new Map([
  ['janela_fechada', 'ATTENDANCE.AGENDAR_MODAL.SUCCESS_JANELA_FECHADA'],
  ['falhou', 'ATTENDANCE.AGENDAR_MODAL.SUCCESS_CONFIRMACAO_FALHOU'],
]);

/** Same as `successMessageKey` in the new interface; null when the list decides the notice. */
const novaSuccessKey = (
  flow: AttendanceFlow,
  body: AttendanceActionBody | null,
  { pedidoEnviado, confirmacao }: AttendanceActionResult,
): string | null => {
  if (flow === 'adiar') return pedidoEnviado ? AVISO_PEDIDO_ENVIADO : null;
  return CONFIRMACAO_KEYS.get(confirmacao ?? '') ?? successMessageKey(flow, body);
};

// ---- Notice of a kept lead (new interface): the server may have made it a request ----

const AVISO_PEDIDO_ENVIADO = 'ARQOS_LEADS.AVISO.PEDIDO_ENVIADO';

const virouPedido = (lead: Lead | undefined): boolean => lead?.pedido_pendente === 'adiamento';

/** The list already shows the action. */
export const manterNaLista = (lead: Lead | undefined): boolean =>
  !lead || lead.parado_em === 'adiados' || virouPedido(lead);

/** Notice (i18n key) for the lead as the list shows it. */
export const avisoDoManter = (lead: Lead | undefined): string =>
  virouPedido(lead) ? AVISO_PEDIDO_ENVIADO : 'ARQOS_LEADS.AVISO.ADIADO';

// ---- Session (which flow is open, in-flight guard, inline error) ----

export interface ActiveFlow {
  flow: AttendanceFlow;
  ctx: AttendanceFlowContext;
  requestMode: boolean;
  /** Minimum length of the motivo: the usual one until the server refuses it with another. */
  minimo: number;
  /** The server wants the feedback of the visit as the motivo (learned with `minimo`). */
  posVisita: boolean;
  /** User and account that opened it (`interfaceKey`); null before the profile loads. */
  dono?: string | null;
  /** Opened in the new interface; the fields below exist only then. */
  nova?: boolean;
  /** Rule of keeping the lead, once the server told it: a request (its number) or a guarantee. */
  regra?: { pedido?: number };
  /** Sentence of the server refusing the action. */
  recusa?: string;
  /** Empreendimento the server suggests to aguardar. */
  sugestao?: string;
  /** Text of a refused request of this lead, to start from. */
  rascunho?: string;
}

/** The discard waits for the supervision: the lead stays where it is. */
export const soPediuDescarte = ({ flow, requestMode }: ActiveFlow): boolean =>
  isDiscardFlow(flow) && requestMode;

/** Once accepted, the lead is no longer of the broker, and the server refuses its conversation. */
export const tiraOLead = (active: ActiveFlow): boolean =>
  active.flow === 'ia' || (isDiscardFlow(active.flow) && !soPediuDescarte(active));

export interface FlowSession {
  active: ActiveFlow | null;
  submitting: boolean;
  /** Inline error (adiar, aguardar and agendar modals); other flows report through a toast. */
  error: string | null;
  /** The error is about this field, and goes only when it changes. */
  errorOn?: 'empreendimento';
}

export const INITIAL_FLOW_SESSION: FlowSession = { active: null, submitting: false, error: null };

export interface FlowOutcome {
  close: boolean;
  toast: string | null;
  inlineError: string | null;
  errorOn?: FlowSession['errorOn'];
  /** Learned from a refused motivo; absent keeps what the session has. */
  minimo?: number;
  posVisita?: true;
  /** Sentence of the refusal; only in the new interface. */
  recusa?: string;
}

export type FlowSessionAction =
  | {
      type: 'open';
      flow: AttendanceFlow;
      ctx: AttendanceFlowContext;
      canDirect: boolean;
      dono?: string | null;
      nova?: boolean;
      rascunho?: string;
    }
  /** Answer of attendance_action/status to this opening. */
  | { type: 'status'; status: AttendanceStatus }
  /** "É para marcar visita?" link of the adiar modal. */
  | { type: 'switch'; flow: AttendanceFlow }
  | { type: 'cancel' }
  /** Another lead came to the screen. What was already sent goes on by itself. */
  | { type: 'larga' }
  | { type: 'submit' }
  | { type: 'finish'; outcome: FlowOutcome }
  /** The agent changed the form: the motivo, or the field in `changed`. */
  | { type: 'clearError'; changed?: FlowSession['errorOn'] }
  /** User and account signed in now. */
  | { type: 'dono'; dono: string | null };

const USUAL_MOTIVO = { minimo: ADIAR_MOTIVO_MIN, posVisita: false };

/** What the status adds to an open motivo modal. A body that is not a status adds nothing. */
const withStatus = (active: ActiveFlow, status: AttendanceStatus): ActiveFlow => {
  if (!active.nova || typeof status?.estado !== 'string') return active;
  if (active.flow === 'aguardar') {
    const sugestao = VISITA_EMPREENDIMENTOS.find(e => e === status.empreendimento_em_lancamento);
    return sugestao ? { ...active, sugestao } : active;
  }
  if (active.flow !== 'adiar') return active;
  const { pedido_a_aprovar: pedido, pedido_vencido: vencido } = status;
  const feedbackMinimo = parseMotivoMin(status.feedback_minimo);
  const learned = active.posVisita || active.minimo !== ADIAR_MOTIVO_MIN;
  return {
    ...active,
    regra: typeof pedido === 'number' ? { pedido } : {},
    ...(vencido && { recusa: vencido }),
    ...(feedbackMinimo && !learned && { minimo: feedbackMinimo, posVisita: true }),
  };
};

export const flowSessionReducer = (state: FlowSession, action: FlowSessionAction): FlowSession => {
  switch (action.type) {
    case 'open':
      // One flow at a time: a re-open must not swap the ctx under a filled form.
      if (state.active) return state;
      return {
        active: {
          flow: action.flow,
          ctx: action.ctx,
          requestMode: isDiscardRequestMode(action.flow, action.canDirect),
          ...USUAL_MOTIVO,
          ...(action.dono !== undefined && { dono: action.dono }),
          ...(action.nova && { nova: true }),
          ...(action.rascunho && { rascunho: action.rascunho }),
        },
        submitting: false,
        error: null,
      };
    case 'status': {
      const active = state.active && withStatus(state.active, action.status);
      return active === state.active ? state : { ...state, active };
    }
    case 'switch': {
      if (state.active?.flow !== 'adiar' || state.submitting) return state;
      const { ctx, requestMode, dono, nova } = state.active;
      // The follow-up button asked for adiar: its click must not be replayed by another flow.
      return {
        active: {
          flow: action.flow,
          ctx: {
            conversationId: ctx.conversationId,
            ...(ctx.onDone && { onDone: ctx.onDone }),
            ...(ctx.onSending && { onSending: ctx.onSending }),
          },
          requestMode,
          ...USUAL_MOTIVO,
          ...(dono !== undefined && { dono }),
          ...(nova && { nova }),
        },
        submitting: false,
        error: null,
      };
    }
    case 'cancel':
      return state.submitting ? state : INITIAL_FLOW_SESSION;
    case 'larga':
      return INITIAL_FLOW_SESSION;
    case 'submit':
      if (!state.active || state.submitting) return state;
      return {
        active: state.active.recusa ? { ...state.active, recusa: undefined } : state.active,
        submitting: true,
        error: null,
      };
    case 'finish':
      if (action.outcome.close) return INITIAL_FLOW_SESSION;
      return {
        active: state.active && {
          ...state.active,
          minimo: action.outcome.minimo ?? state.active.minimo,
          posVisita: action.outcome.posVisita ?? state.active.posVisita,
          ...(action.outcome.recusa && { recusa: action.outcome.recusa }),
        },
        submitting: false,
        error: action.outcome.inlineError,
        ...(action.outcome.errorOn && { errorOn: action.outcome.errorOn }),
      };
    case 'clearError':
      if (!state.error || (state.errorOn && state.errorOn !== action.changed)) return state;
      return { active: state.active, submitting: state.submitting, error: null };
    case 'dono':
      if (!state.active || state.active.dono === action.dono) return state;
      // The profile loaded after the opening: nobody else came in.
      if (state.active.dono === null) {
        return { ...state, active: { ...state.active, dono: action.dono } };
      }
      // The same number is another conversation there.
      return INITIAL_FLOW_SESSION;
  }
};

export interface FlowDeps {
  runAction: (
    conversationId: number,
    body: AttendanceActionBody,
  ) => Promise<AttendanceActionResult>;
  clickOption: (payload: {
    conversationId: number;
    item: MessageOptionItem;
    messageId: number;
    frameConfirmed: true;
  }) => Promise<unknown>;
}

export type FlowResult =
  /** No key: the notice waits for the list (`avisoDoManter`). */
  | { status: 'success'; messageKey: string | null }
  | ({ status: 'error' } & AttendanceError)
  | { status: 'invalid' }
  /** The account was switched while the request was in flight. */
  | { status: 'canceled' };

// Thunk rejections carry an AttendanceError; anything else is the generic error.
const toFlowError = (error: unknown): FlowResult => ({
  status: 'error',
  ...narrowAttendanceError(error),
});

/**
 * Runs a confirmed flow (AttendanceFlowHost runAction / runInteractiveReplyOnly):
 * attendance_action (except enviar_msg) → replay of the follow-up click with
 * frame_confirmed. The action names the button's message, so the server refuses a request
 * that is already cancelled before acting. Returns null — sending nothing — when no flow is
 * open (cancelled) or one is already in flight. Call it with the session from before `submit`.
 */
export const submitFlow = async (
  deps: FlowDeps,
  session: FlowSession,
  input: FlowInput,
): Promise<FlowResult | null> => {
  if (!session.active || session.submitting) return null;
  const { flow, ctx, requestMode, minimo, nova } = session.active;
  if (!flowInputValid(flow, input, minimo)) return { status: 'invalid' };
  // requestMode already folds in canDirect for discard (legacy is always suggest).
  const body = flowActionBody(flow, input, !requestMode);
  if (body && ctx.replayClick) body.in_reply_to = ctx.replayClick.messageId;
  let result: AttendanceActionResult = { pedidoEnviado: false };
  try {
    if (body) result = await deps.runAction(ctx.conversationId, body);
    if (ctx.replayClick) {
      await deps.clickOption({
        conversationId: ctx.conversationId,
        item: ctx.replayClick.item,
        messageId: ctx.replayClick.messageId,
        frameConfirmed: true,
      });
    }
  } catch (error) {
    if (isCanceledError(error)) return { status: 'canceled' };
    return toFlowError(error);
  }
  return {
    status: 'success',
    messageKey: nova
      ? novaSuccessKey(flow, body, result)
      : successMessageKey(flow, body, result.pedidoEnviado),
  };
};

// The server refuses the new flows with bare codes too: those never reach the user.
const userText = (message: string): string =>
  isMachineCode(message) ? I18n.t('ATTENDANCE.ERROR') : message;

/**
 * What the host does with a result. A conflict (409) always closes and toasts: there is
 * nothing to fix, and resubmitting would repeat the action. Adiar, aguardar and agendar
 * keep the modal open on errors so the agent keeps the input; MOTIVO_REQUIRED and the visit
 * refusals show fixed copy. Aguardar closes when a supervisor decision is pending (nothing
 * to fix there). The other flows close and toast, as the web closes those dialogs before
 * the request. `active` gives the minimum in force, for a refusal that does not state it.
 * In the new interface, a sentence of the server always stays in the motivo modals.
 */
export const flowOutcome = (
  flow: AttendanceFlow,
  result: FlowResult,
  active: Pick<ActiveFlow, 'minimo' | 'nova'> = USUAL_MOTIVO,
): FlowOutcome => {
  if (result.status === 'success') {
    const toast = result.messageKey && I18n.t(result.messageKey);
    return { close: true, toast, inlineError: null };
  }
  if (result.status === 'canceled') return { close: true, toast: null, inlineError: null };
  if (result.status === 'invalid') return { close: false, toast: null, inlineError: null };
  if (result.conflict) return { close: true, toast: result.message, inlineError: null };
  if (result.code === 'MOTIVO_REQUIRED' && (flow === 'adiar' || flow === 'aguardar')) {
    const scope = flow === 'adiar' ? 'ADIAR_MODAL' : 'AGUARDAR_MODAL';
    const { minimo, posVisita } = result;
    return {
      close: false,
      toast: null,
      inlineError: I18n.t(`ATTENDANCE.${scope}.MOTIVO_REQUIRED`, {
        minimo: minimo ?? active.minimo,
      }),
      minimo,
      posVisita,
    };
  }
  if (flow === 'aguardar' && active.nova && result.reason === 'empreendimento') {
    return {
      close: false,
      toast: null,
      inlineError: I18n.t('ATTENDANCE.AGUARDAR_MODAL.EMPREENDIMENTO_RECUSADO'),
      errorOn: 'empreendimento',
    };
  }
  if (result.recusado && (flow === 'adiar' || flow === 'aguardar')) {
    return { close: false, toast: null, inlineError: null, recusa: result.message };
  }
  if (flow === 'adiar') {
    const inlineError = active.nova ? userText(result.message) : result.message;
    return { close: false, toast: null, inlineError };
  }
  if (flow === 'agendar') {
    const key =
      active.nova && result.reason === 'corretor_so_supervisao'
        ? 'ATTENDANCE.AGENDAR_MODAL.ERRORS.CORRETOR_SO_SUPERVISAO'
        : visitaErrorKey(result.reason);
    return {
      close: false,
      toast: null,
      inlineError: key ? I18n.t(key) : userText(result.message),
    };
  }
  if (flow === 'aguardar' && result.code !== 'PENDENTE_SUPERVISAO') {
    return { close: false, toast: null, inlineError: userText(result.message) };
  }
  const hidesCodes =
    active.nova || flow === 'aguardar' || flow === 'retomar' || flow === 'encerrar';
  const toast = hidesCodes ? userText(result.message) : result.message;
  return { close: true, toast, inlineError: null };
};
