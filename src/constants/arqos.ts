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

/** Marks a contact that is not a lead. Only administrators and supervisors may take it off. */
export const ARQOS_NOT_LEAD_LABEL = 'arqos';
