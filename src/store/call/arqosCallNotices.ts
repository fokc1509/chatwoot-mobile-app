import i18n from '@/i18n';
import { showToast } from '@/utils/toastUtils';

/** The Arqos join shows its own notices, except when it never started. */
export const toastArqosAnswerOutcome = (status: string) => {
  if (status !== 'locked') return;
  showToast({ message: i18n.t('CONVERSATION.CALLS.ARQOS.ANSWER_LOCKED') });
};
