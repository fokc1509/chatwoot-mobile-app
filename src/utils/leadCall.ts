import I18n from '@/i18n';
import type { AppDispatch } from '@/store';
import { arqosAlternateFlow } from '@/store/call/arqosAlternateFlow';
import { showToast } from '@/utils/toastUtils';

export interface StartLeadCallParams {
  accountId: number;
  displayId: number;
  nome: string | null;
  telefone: string | null;
}

/**
 * The single entry point that starts a call to a lead: through the inbox of its conversation, never
 * the phone's dialer. The call shows its own notices, dialogs and screen.
 */
export const startLeadCall = (
  dispatch: AppDispatch,
  { accountId, displayId, nome, telefone }: StartLeadCallParams,
) => {
  // The server refuses it without saying why.
  if (!telefone?.trim()) {
    showToast({ message: I18n.t('LIGACOES.ERRORS.NO_PHONE') });
    return;
  }
  dispatch((thunkDispatch, getState) =>
    arqosAlternateFlow.run(thunkDispatch, getState, {
      accountId,
      conversationDisplayId: displayId,
      caller: { name: nome, phone: telefone },
    }),
  );
};
