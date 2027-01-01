import type { AppDispatch } from '@/store';
import { arqosOutboundActions } from '@/store/call/arqosOutboundActions';
import { subscribeToCallChoices } from '@/utils/callChoiceEvents';
import { showToast } from '@/utils/toastUtils';

import { startLeadCall } from '../leadCall';

jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/store/call/arqosOutboundActions', () => ({
  arqosOutboundActions: { start: jest.fn() },
}));

const start = arqosOutboundActions.start as unknown as jest.Mock;
const state = {
  auth: { user: { id: 1, account_id: 1 } },
  calls: { calls: [], placingCall: null, isJoining: false },
  inboxes: {
    ids: [7],
    entities: {
      7: {
        id: 7,
        callingEnabled: true,
        whatsappCallingConfig: { provider: 'meta', secondary: { provider: 'wzz', enabled: true } },
      },
    },
  },
  conversations: { ids: [42], entities: { 42: { id: 42, inboxId: 7 } } },
};
const dispatch: jest.Mock = jest.fn(action =>
  typeof action === 'function' ? action(dispatch, () => state) : action,
);
const call = (telefone: string | null, nome: string | null = 'Ana') =>
  startLeadCall(dispatch as unknown as AppDispatch, {
    accountId: 1,
    displayId: 42,
    nome,
    telefone,
  });

describe('startLeadCall', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    start.mockReset().mockReturnValue({ unwrap: async () => 'ringing' });
  });

  it('calls through the conversation of the lead, whose inbox it does not know', () => {
    call('+550000000000');
    expect(arqosOutboundActions.start).toHaveBeenCalledWith({
      accountId: 1,
      conversationDisplayId: 42,
      caller: { name: 'Ana', phone: '+550000000000' },
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('calls by the alternate line once the user chooses it', async () => {
    const unsubscribe = subscribeToCallChoices(({ settle }) => settle('alternate'));
    start.mockReturnValueOnce({
      unwrap: async () => ({
        status: 'alternate_offered',
        reason: 'line_disconnected',
        alternate: { line: 'secondary', provider: 'wzz' },
      }),
    });
    call('+550000000000');
    await new Promise(resolve => setImmediate(resolve));
    const params = {
      accountId: 1,
      conversationDisplayId: 42,
      caller: { name: 'Ana', phone: '+550000000000' },
    };
    expect(start.mock.calls).toEqual([
      [params],
      [{ ...params, line: 'secondary', expectedProvider: 'wzz' }],
    ]);
    unsubscribe();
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
