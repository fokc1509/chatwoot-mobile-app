// Arqos switches over upstream features. Plain module without imports, so any file can read it.

/**
 * Arqos sends Meta templates through its own screen (META_TEMPLATES, phase 3), so every entry
 * to the upstream WhatsApp templates sheet stays hidden: two template paths would confuse agents.
 */
export const ARQOS_HIDE_UPSTREAM_TEMPLATES: boolean = true;

/**
 * Conversations are discarded/resolved one by one, through the Arqos flow that asks for a reason:
 * the bulk selection bar has no Status action and no status change reaches several conversations.
 */
export const ARQOS_DISABLE_BULK_STATUS: boolean = true;

/**
 * New interface for brokers (Leads). Off, the app neither asks for the access nor offers it in
 * Settings, and everyone stays on today's interface.
 */
export const ARQOS_LEADS_ENABLED: boolean = true;

/** Marks a contact that is not a lead. Only administrators and supervisors may take it off. */
export const ARQOS_NOT_LEAD_LABEL = 'arqos';

/**
 * Labels tied to the status or the line of a commercial conversation: adding or removing one in
 * bulk would be a bulk discard/resolution by another name. Source: cw-arqos
 * `app/listeners/attendance_status_listener.rb`, with the vocabulary in
 * `app/services/followups/attendance_status.rb` (STATUS_BY_LABEL and TERMINAL_LABELS; `cliente`
 * and `arqos` do not change the status by themselves, but make a resolved conversation legal).
 * `aguardando-lancamento` is a place in the broker line (`followups/aguardando_lancamento.rb`).
 */
export const ARQOS_BULK_HIDDEN_LABELS: readonly string[] = [
  'cliente',
  'descartado',
  'reativacao',
  'optout',
  'invalido',
  'fup-ia',
  'inteligencia_arqos',
  'fup-corretor',
  'blackteam',
  'remaxsf',
  'aguardando-lancamento',
  ARQOS_NOT_LEAD_LABEL,
];
