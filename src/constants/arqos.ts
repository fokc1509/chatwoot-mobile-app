// Arqos switches over upstream features. Plain module without imports, so any file can read it.

/**
 * Arqos sends Meta templates through its own screen (META_TEMPLATES, phase 3), so every entry
 * to the upstream WhatsApp templates sheet stays hidden: two template paths would confuse agents.
 */
export const ARQOS_HIDE_UPSTREAM_TEMPLATES: boolean = true;
