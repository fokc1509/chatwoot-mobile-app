import { configureStore } from '@reduxjs/toolkit';
import React from 'react';
import { Modal, Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { apiService } from '@/services/APIService';
import conversationReducer from '@/store/conversation/conversationSlice';
import { showToast } from '@/utils/toastUtils';
import { AdiarModal } from '../AdiarModal';
import { AttendanceFlowProvider, useAttendanceFlow } from '../AttendanceFlowHost';
import type { AttendanceFlowContext } from '../attendanceFlowViewModel';

// Real texts and a real store; only the server is fake.
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('@/i18n', () => {
  const texts = jest.requireActual('@/i18n/pt_BR.json');
  return {
    __esModule: true,
    default: {
      t: (key: string, params: Record<string, unknown> = {}) =>
        key
          .split('.')
          .reduce((tree, part) => tree[part], texts)
          .replace(/%\{(\w+)\}/g, (_: string, name: string) => String(params[name])),
    },
  };
});
jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/store/conversation/conversationService', () => ({
  ConversationService: {
    fetchConversation: jest.fn().mockResolvedValue({ conversation: { id: 7 } }),
  },
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@/theme/useTailwind', () => ({
  useTailwind: () => ({ style: () => ({}), color: () => '', isDark: false }),
}));
jest.mock('../AgendarVisitaModal', () => ({ AgendarVisitaModal: 'AgendarVisitaModal' }));
jest.mock('../DiscardModal', () => ({ DiscardModal: 'DiscardModal' }));
let mockStore: ReturnType<typeof makeStore>;
jest.mock('react-redux', () => ({ useStore: () => mockStore }));
jest.mock('@/hooks', () => ({
  useAppDispatch: () => mockStore.dispatch,
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockStore.getState()),
}));
jest.mock('@/store/auth/authSelectors', () => ({
  selectUser: () => null,
  selectCurrentUserAccountId: () => 1,
}));

const makeStore = () => configureStore({ reducer: { conversations: conversationReducer } });
const post = apiService.post as jest.Mock;
const refusal = (status: number, data: unknown) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });

const button: AttendanceFlowContext = {
  conversationId: 7,
  replayClick: { item: { title: 'Adiar', value: 'adiar', frame: 'adiar_modal' }, messageId: 55 },
};

let tree: ReactTestRenderer;
let api: ReturnType<typeof useAttendanceFlow>;
const Probe = () => {
  api = useAttendanceFlow();
  return null;
};

const modal = () => tree.root.findAllByType(Modal).find(({ props }) => props.visible);
const texts = () =>
  modal()!
    .findAllByType(Text)
    .map(({ props }) => props.children);
const confirm = (label: string) =>
  modal()!.find(node => node.props.text === label && typeof node.type !== 'string').props;
const type = (text: string) =>
  act(async () => modal()!.findByType(TextInput).props.onChangeText(text));
const open = (flow: Parameters<typeof api.open>[0], ctx = button) =>
  act(async () => api.open(flow, ctx));
const press = (label: string) => act(async () => confirm(label).onPress());

const ADIAR = 'Confirmar adiamento';

const mount = async () => {
  mockStore = makeStore();
  await act(async () => {
    tree = create(
      <AttendanceFlowProvider>
        <Probe />
      </AttendanceFlowProvider>,
    );
  });
};

// React Native loads its components on first use: on a cold cache that alone may take seconds.
beforeAll(async () => {
  await mount();
  await open('adiar');
  await act(async () => tree.unmount());
}, 60_000);
beforeEach(async () => {
  post.mockReset();
  (showToast as jest.Mock).mockClear();
  await mount();
});
afterEach(() => act(async () => tree.unmount()));

describe('AttendanceFlowProvider', () => {
  it('a 409 closes the adiar modal with the server sentence and sends no click', async () => {
    const error = 'Este pedido de manter o lead foi cancelado porque a visita foi agendada.';
    post.mockRejectedValue(refusal(409, { error, code: 'PEDIDO_CANCELADO_VISITA' }));
    await open('adiar');
    await type('lead viajando');
    await press(ADIAR);

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(
      'conversations/7/attendance_action',
      { action_type: 'vigia_adiar', bucket: null, motivo: 'lead viajando', in_reply_to: 55 },
      expect.anything(),
    );
    expect(modal()).toBeUndefined();
    expect(showToast).toHaveBeenCalledWith({ message: error });
  });

  it.each([
    ['', 'Contato adiado por 15 dias'],
    [{ pedido_enviado: true }, 'Pedido enviado à supervisão'],
  ])('adiar answered with %j toasts "%s"', async (data, message) => {
    post.mockResolvedValue({ data });
    await open('adiar', { conversationId: 7 });
    await type('lead viajando');
    await press(ADIAR);

    expect(modal()).toBeUndefined();
    expect(showToast).toHaveBeenCalledWith({ message });
  });

  it('after a visit, the adiar modal follows the minimum of the server until it closes', async () => {
    const LABEL = 'Motivo do adiamento (obrigatório)';
    const FEEDBACK = 'Como foi a visita e por que manter o lead?';
    const REQUIRED = 'Informe um motivo com pelo menos 20 caracteres.';
    post.mockRejectedValue(
      refusal(422, { code: 'MOTIVO_REQUIRED', error: 'x', minimo: 20, pos_visita: true }),
    );
    await open('adiar');
    await type('lead viajando');
    expect(texts()).toEqual(expect.arrayContaining([LABEL, '13 caracteres (mínimo 5)']));
    await press(ADIAR);

    expect(modal()!.findByType(TextInput).props.value).toBe('lead viajando');
    expect(texts()).toEqual(
      expect.arrayContaining([FEEDBACK, REQUIRED, '13 caracteres (mínimo 20)']),
    );
    expect(texts()).not.toContain(LABEL);
    expect(confirm(ADIAR).disabled).toBe(true);

    await type('lead viajando ate dia 15');
    expect(texts()).toContain('24 caracteres (mínimo 20)');
    expect(texts()).not.toContain(REQUIRED);
    expect(confirm(ADIAR).disabled).toBe(false);

    await press('Cancelar');
    expect(modal()).toBeUndefined();
    await open('adiar');
    await type('lead viajando');
    expect(texts()).toEqual(expect.arrayContaining([LABEL, '13 caracteres (mínimo 5)']));
    expect(confirm(ADIAR).disabled).toBe(false);
  });

  it('a later refusal without a minimum repeats the one already learned', async () => {
    post.mockRejectedValueOnce(
      refusal(422, { code: 'MOTIVO_REQUIRED', error: 'x', minimo: 20, pos_visita: true }),
    );
    post.mockRejectedValueOnce(refusal(422, { code: 'MOTIVO_REQUIRED', error: 'x' }));
    await open('adiar');
    await type('lead viajando');
    await press(ADIAR);
    await type('lead viajando ate dia 15');
    await press(ADIAR);

    expect(texts()).toContain('Informe um motivo com pelo menos 20 caracteres.');
  });

  it('the adiar modal keeps its minimum and its question while it fades to the visit modal', async () => {
    post.mockRejectedValue(
      refusal(422, { code: 'MOTIVO_REQUIRED', error: 'x', minimo: 20, pos_visita: true }),
    );
    await open('adiar');
    await type('lead viajando');
    await press(ADIAR);
    await act(async () => modal()!.findByProps({ accessibilityRole: 'link' }).props.onPress());

    const adiar = tree.root
      .findAllByType(AdiarModal)
      .find(({ props }) => props.scope !== 'AGUARDAR_MODAL');
    expect(adiar!.props).toMatchObject({ visible: false, minimo: 20, posVisita: true });
  });

  it('the aguardar modal uses the same minimum', async () => {
    post.mockRejectedValue(refusal(422, { code: 'MOTIVO_REQUIRED', error: 'x', minimo: 12 }));
    await open('aguardar', { conversationId: 7 });
    await type('Alameda');
    expect(texts()).toContain('7 caracteres (mínimo 5)');
    await press('Confirmar');

    expect(texts()).toEqual(
      expect.arrayContaining([
        'Motivo (obrigatório)',
        'Informe um motivo com pelo menos 12 caracteres.',
        '7 caracteres (mínimo 12)',
      ]),
    );
    expect(confirm('Confirmar').disabled).toBe(true);
  });
});
