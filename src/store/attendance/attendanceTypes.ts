// Types for the Arqos attendance flow (follow-up buttons, Descartar/Adiar/Mover p/ IA,
// approvals). Request bodies and the status response are snake_case on the wire and are
// used raw — never camelCased (only messages/inboxes/conversations are).

/** One button of a follow-up `input_select` note (camelCased message content). */
export type MessageOptionItem = {
  title: string;
  value: string;
  /**
   * Declared behavior: discard | adiar_modal | ia_confirm | enviar_msg_confirm |
   * agendar_modal | aguardar_modal.
   */
  frame?: string;
};

/** Which flow a tapped option opens (`direct` = post the click as-is). */
export type OptionFlow =
  | 'direct'
  | 'discard'
  | 'adiar'
  | 'ia'
  | 'enviar_msg'
  | 'discard_request_legacy'
  | 'agendar'
  | 'aguardar'
  | 'retomar'
  /** Ends the follow-up of a visit that already happened. */
  | 'encerrar';

export type DiscardBucket = 'reativacao' | 'descartado';

export type AttendanceActionType =
  | 'discard'
  | 'request_discard'
  | 'suggest_discard'
  | 'switch_to_ia'
  | 'vigia_adiar'
  | 'agendar_visita'
  | 'aguardar_lancamento'
  | 'retomar_atendimento'
  | 'encerrar_visita';

/** Visit chosen by the agent: `data` YYYY-MM-DD, `hora` HH:MM. */
export type VisitaInput = { data: string; hora: string; empreendimento: string };

/** Body of POST conversations/:id/attendance_action (same keys the web sends). */
export type AttendanceActionBody = {
  action_type: AttendanceActionType;
  bucket: DiscardBucket | null;
  motivo: string | null;
  /** agendar_visita only: YYYY-MM-DD. */
  data?: string;
  /** agendar_visita only: HH:MM. */
  hora?: string;
  /** agendar_visita, and aguardar_lancamento in the new interface. */
  empreendimento?: string;
  /** Message of the tapped button: the server refuses (409) a request a visit cancelled. */
  in_reply_to?: number;
};

/** Outcome of an accepted attendance_action. */
export type AttendanceActionResult = {
  /** The lead is not kept yet: the request waits for the supervision (vigia_adiar). */
  pedidoEnviado: boolean;
  /** agendar_visita: what happened to the message that confirms the visit to the lead. */
  confirmacao?: string;
};

/** Body of POST conversations/:id/interactive_messages. */
export type InteractiveClickBody = {
  selected_option_label: string;
  selected_option_value: string;
  in_reply_to: number;
  frame_confirmed?: true;
};

export type AttendanceApprovalOption = { label: string; value: string };

export type AttendanceApprovalContext = {
  motivo?: string;
  bucket?: string;
  solicitante?: string;
  streak?: number;
  origem?: string;
  solicitado_em?: string;
};

/** What the server already knows about an action, to be told before it is sent. */
type AttendanceStatusRules = {
  /** Minimum length of the feedback that keeps a lead after a visit. */
  feedback_minimo?: number;
  /** Number of the request to keep the lead, when the supervision must approve it. */
  pedido_a_aprovar?: number;
  /** Sentence of the refusal: the lead can no longer be kept. */
  pedido_vencido?: string;
  /** Project of the lead, when it is one to be launched. */
  empreendimento_em_lancamento?: string;
};

/** Raw response of GET conversations/:id/attendance_action/status (snake_case). */
export type AttendanceStatus = AttendanceStatusRules &
  (
    | { estado: 'aguardando_acao' }
    | { estado: 'countdown'; deadline_at: string }
    | { estado: 'sem_cobranca'; motivo: string }
    | {
        estado: 'aprovacao_pendente';
        tipo: 'adiamento' | 'devolucao_ia' | 'descarte';
        pode_aprovar: boolean;
        message_id: number;
        opcoes: AttendanceApprovalOption[];
        contexto: AttendanceApprovalContext;
      }
  );
