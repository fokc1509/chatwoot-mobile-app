import i18n from '@/i18n';
import type { ArqosPermissionFailure } from '@/services/voice/arqos/arqosCallErrors';
import { showToast } from '@/utils/toastUtils';

const TEXTS = 'CONVERSATION.CALLS.ARQOS';

/** The Arqos join shows its own notices, except when it never started. */
export const toastArqosAnswerOutcome = (status: string) => {
  if (status !== 'locked') return;
  showToast({ message: i18n.t(`${TEXTS}.ANSWER_LOCKED`) });
};

// Each has its text under the same name in capitals.
const KNOWN_CODES = [
  'line_disconnected',
  'line_token_invalid',
  'call_in_progress',
  'line_changed',
  'calls_disabled',
  'provider_unreachable',
  'dial_unconfirmed',
  'lines_busy',
  'provider_error',
  'permission_rate_limited',
  'permission_request_failed',
];

/**
 * Tells why the server refused a request: the app's own text for a `code` it knows, else the text
 * of the server, else that the inbox cannot call. Not for a missing permission or a lost session.
 */
export const toastArqosFailure = ({ code, text }: ArqosPermissionFailure) => {
  const key = code && KNOWN_CODES.includes(code) ? code.toUpperCase() : undefined;
  showToast({ message: key || !text ? i18n.t(`${TEXTS}.${key ?? 'OUTBOUND_FAILED'}`) : text });
};
