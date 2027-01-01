import type { Inbox } from '@/types/Inbox';
import type { Message } from '@/types/Message';
import type {
  AttendanceActionBody,
  DiscardBucket,
  InteractiveClickBody,
  MessageOptionItem,
  OptionFlow,
  VisitaInput,
} from './attendanceTypes';

// Port of cw-arqos `helper/comercial.js` (isBotoesEnabled / Comercial.botoes?): the new
// `automacoes_comerciais` setting governs when present; the legacy
// `custom_button_labels` flag is only a fallback when the setting is absent.
export const isCommercialInbox = (inbox: Inbox | null | undefined): boolean => {
  const ac = inbox?.automacoesComerciais;
  if (ac && 'enabled' in ac) {
    return ac.enabled === true && ac.botoes?.enabled === true;
  }
  return inbox?.customButtonLabels?.enabled === true;
};

// Port of the server's `Comercial.comercial?` (app/services/comercial.rb), which decides whether
// labels drive the attendance. Unlike isCommercialInbox it ignores the buttons and the legacy flag.
export const hasCommercialAutomations = (inbox: Inbox | null | undefined): boolean =>
  inbox?.automacoesComerciais?.enabled === true;

// Conversation of the corretor's line (ResolveAction.vue isLinhaCorretor; the server's
// Followups::PreReserva.linha_corretor? refuses a visit outside it).
export const LINHA_CORRETOR_LABEL = 'fup-corretor';

// Lead parked until a launch (`helper/attendanceFlow.js` AGUARDANDO_LANCAMENTO_LABEL).
export const AGUARDANDO_LANCAMENTO_LABEL = 'aguardando-lancamento';

// Same rule on the server (attendance_actions_controller#direct_discard_allowed?).
export { canDirectDiscard } from '@/utils/rolePermissions';

// Port of `helper/attendanceFlow.js` FRAME_FLOWS: a button's declared frame decides.
const FRAME_FLOWS: Record<string, OptionFlow> = {
  discard: 'discard',
  adiar_modal: 'adiar',
  ia_confirm: 'ia',
  enviar_msg_confirm: 'enviar_msg',
  agendar_modal: 'agendar',
  aguardar_modal: 'aguardar',
};

// Legacy fallback (INTERCEPT_ACTION_TYPES): buttons without a frame routed by value.
const LEGACY_VALUE_FLOWS: Record<string, OptionFlow> = {
  descartar: 'discard',
  adiar: 'adiar',
  mover_ia: 'ia',
  enviar_msg: 'enviar_msg',
  aguardar_lancamento: 'aguardar',
};

const lookup = (map: Record<string, OptionFlow>, key: string): OptionFlow | undefined =>
  Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;

export type OptionFlowContext = {
  inbox: Inbox | null | undefined;
  message: Pick<Message, 'contentAttributes'> | null | undefined;
  conversation: { customAttributes?: Record<string, unknown> | null } | null | undefined;
};

// Port of OptionsBubble.vue `shouldInterceptClick` + buildAttendanceFlowPayload: only
// follow-up notes (followupExecutionId) in a commercial inbox are intercepted. A declared
// frame decides outright (unknown frame → direct); otherwise the legacy values open their
// flow, and legacy `aprovar` opens the discard request (suggest_discard) unless a discard
// was already suggested.
export const resolveOptionFlow = (
  item: MessageOptionItem,
  { inbox, message, conversation }: OptionFlowContext,
): OptionFlow => {
  if (!isCommercialInbox(inbox) || !message?.contentAttributes?.followupExecutionId) {
    return 'direct';
  }
  if (item.frame) return lookup(FRAME_FLOWS, item.frame) ?? 'direct';
  const legacy = lookup(LEGACY_VALUE_FLOWS, item.value);
  if (legacy) return legacy;
  if (item.value === 'aprovar' && !conversation?.customAttributes?.descarteSolicitado) {
    return 'discard_request_legacy';
  }
  return 'direct';
};

/** Bare machine code ('nao_aplicavel'), as opposed to a user-facing text. */
export const isMachineCode = (text: unknown): text is string =>
  typeof text === 'string' && /^[a-z_]+$/.test(text);

// Canonical discard motivos (ConversationWorkflow/attendanceMotivos.js). `value` is the
// pt-BR string persisted to the backend / CV; "Outro" sends the free text instead.
export const DISCARD_MOTIVOS = [
  { key: 'NAO_RESPONDE', value: 'Não responde' },
  { key: 'OUTRAS_METRAGENS', value: 'Deseja outras metragens' },
  { key: 'SEM_PERFIL_FINANCEIRO', value: 'Não tem perfil financeiro' },
  { key: 'SEM_INTERESSE_REGIAO', value: 'Não tem interesse na região' },
] as const;

/** Usual server minimum for the adiar motivo (AttendanceActionService::MOTIVO_MIN). */
export const ADIAR_MOTIVO_MIN = 5;

/** `minimo` of a MOTIVO_REQUIRED refusal (larger after a visit); undefined when unusable. */
export const parseMotivoMin = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;

// Bodies mirror the web's ConversationApi.attendanceAction, which always sends the three
// keys (bucket/motivo null when unused).
export const buildDiscardBody = ({
  bucket,
  motivo,
  direct,
  suggest = false,
}: {
  bucket: DiscardBucket;
  motivo: string;
  direct: boolean;
  /** Legacy `aprovar` button flow (AttendanceFlowHost suggest_discard). */
  suggest?: boolean;
}): AttendanceActionBody => {
  let actionType: AttendanceActionBody['action_type'] = direct ? 'discard' : 'request_discard';
  if (suggest) actionType = 'suggest_discard';
  return { action_type: actionType, bucket, motivo };
};

export const buildAdiarBody = (motivo: string): AttendanceActionBody => ({
  action_type: 'vigia_adiar',
  bucket: null,
  motivo,
});

export const buildSwitchToIaBody = (): AttendanceActionBody => ({
  action_type: 'switch_to_ia',
  bucket: null,
  motivo: null,
});

// A visit also carries its three fields (web ConversationApi.attendanceAction `extra`).
export const buildAgendarBody = ({
  data,
  hora,
  empreendimento,
}: VisitaInput): AttendanceActionBody => ({
  action_type: 'agendar_visita',
  bucket: null,
  motivo: null,
  data,
  hora,
  empreendimento,
});

/** `empreendimento`: the one the lead waits for, asked only in the new interface. */
export const buildAguardarBody = (
  motivo: string,
  empreendimento?: string,
): AttendanceActionBody => ({
  action_type: 'aguardar_lancamento',
  bucket: null,
  motivo,
  ...(empreendimento !== undefined && { empreendimento }),
});

export const buildEncerrarBody = (): AttendanceActionBody => ({
  action_type: 'encerrar_visita',
  bucket: null,
  motivo: null,
});

export const buildRetomarBody = (): AttendanceActionBody => ({
  action_type: 'retomar_atendimento',
  bucket: null,
  motivo: null,
});

// `frame_confirmed: true` marks a reply that passed through a frame (motivo/bucket
// captured); without it the engine blocks adiar/descartar answers.
export const buildClickBody = ({
  item,
  messageId,
  frameConfirmed = false,
}: {
  item: MessageOptionItem;
  messageId: number;
  frameConfirmed?: boolean;
}): InteractiveClickBody => {
  const body: InteractiveClickBody = {
    selected_option_label: item.title,
    selected_option_value: item.value,
    in_reply_to: messageId,
  };
  if (frameConfirmed) body.frame_confirmed = true;
  return body;
};
