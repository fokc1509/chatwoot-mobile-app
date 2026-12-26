import type { AppDispatch } from '@/store';
import { arqosOutboundActions } from '@/store/call/arqosOutboundActions';
import { showToast } from '@/utils/toastUtils';

import { startLeadCall } from '../leadCall';

jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/store/call/arqosOutboundActions', () => ({
  arqosOutboundActions: { start: jest.fn(params => ({ type: 'start', params })) },
}));

const dispatch = jest.fn();
const call = (telefone: string | null, nome: string | null = 'Ana') =>
  startLeadCall(dispatch as unknown as AppDispatch, {
    accountId: 1,
    displayId: 42,
    nome,
    telefone,
  });

describe('startLeadCall', () => {
  beforeEach(() => jest.clearAllMocks());

  it('calls through the conversation of the lead, whose inbox it does not know', () => {
    call('+550000000000');
    expect(arqosOutboundActions.start).toHaveBeenCalledWith({
      accountId: 1,
      conversationDisplayId: 42,
      caller: { name: 'Ana', phone: '+550000000000' },
    });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('calls a lead without a name', () => {
    call('+550000000000', null);
    expect(arqosOutboundActions.start).toHaveBeenCalledWith(
      expect.objectContaining({ caller: { name: null, phone: '+550000000000' } }),
    );
  });

  it.each([null, '', '  '])('says so when the phone is %p, and calls nobody', telefone => {
    call(telefone);
    expect(dispatch).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith({ message: 'LIGACOES.ERRORS.NO_PHONE' });
  });
});
