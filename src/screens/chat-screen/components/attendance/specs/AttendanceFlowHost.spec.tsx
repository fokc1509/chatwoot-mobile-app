import { configureStore } from '@reduxjs/toolkit';
import React from 'react';
import { Modal, ScrollView, Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { OptionSheet } from '@/screens/meta-templates/components/OptionSheet';
import { apiService } from '@/services/APIService';
import { interfaceKey } from '@/store/arqos-interface/arqosInterfaceSelectors';
import arqosInterfaceReducer, { setPreference } from '@/store/arqos-interface/arqosInterfaceSlice';
import { ConversationService } from '@/store/conversation/conversationService';
import conversationReducer from '@/store/conversation/conversationSlice';
import { fetchLeads } from '@/store/lead/leadActions';
import { leadReload } from '@/store/lead/leadReload';
import leadReducer from '@/store/lead/leadSlice';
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
let mockUser: object | null = null;
let mockStore: ReturnType<typeof makeStore>;
jest.mock('react-redux', () => ({ useStore: () => mockStore }));
jest.mock('@/hooks', () => ({
  useAppDispatch: () => mockStore.dispatch,
  useAppSelector: (selector: (state: unknown) => unknown) => selector(mockStore.getState()),
}));
jest.mock('@/store/auth/authSelectors', () => ({
  selectUser: () => mockUser,
  selectCurrentUserAccountId: () => 1,
}));

const SERVER = 'https://atendimento.arqos.online/';
type User = { id: number; account_id: number; name?: string } | null;
const signedIn: { user: User } = { user: { id: 7, account_id: 1 } };
const auth = (state = signedIn, action: { type: string; user?: User }) => {
  if (action.type === 'test/otherAccount') return { user: { id: 7, account_id: 2 } };
  return action.type === 'test/user' ? { user: action.user ?? null } : state;
};
const settings = (state = { installationUrl: SERVER }) => state;
// The server lets the user in; the new interface stays off until the preference is set.
const makeStore = () =>
  configureStore({
    reducer: {
      conversations: conversationReducer,
      auth,
      settings,
      arqosInterface: arqosInterfaceReducer,
      leads: leadReducer,
    },
    preloadedState: {
      arqosInterface: {
        access: { [`${SERVER}|7|1`]: true, [`${SERVER}|7|2`]: true },
        preference: {},
      },
    },
  });
const post = apiService.post as jest.Mock;
const get = apiService.get as jest.Mock;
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
  get.mockReset();
  (showToast as jest.Mock).mockClear();
  await mount();
});
afterEach(async () => {
  leadReload.stop();
  await act(async () => tree.unmount());
});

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

describe('what the caller is told', () => {
  const calls: unknown[] = [];
  const ctx: AttendanceFlowContext = {
    conversationId: 7,
    onSending: sending => calls.push(sending),
    onDone: done => calls.push(done),
  };
  const discard = (times = 1) =>
    act(async () => {
      const form = { step: 2, bucket: 'descartado', motivoKey: 'OUTRO', outroText: 'sem perfil' };
      const { onSubmit } = tree.root.findByType('DiscardModal' as never).props;
      for (let i = 0; i < times; i += 1) onSubmit(form);
    });
  beforeEach(() => void calls.splice(0));

  it('nothing until it is sent, nor when it is cancelled', async () => {
    await open('ia', ctx);
    await press('Cancelar');
    expect(calls).toEqual([]);
  });

  it('that it is sending, and after the answer that it was done', async () => {
    let answer!: (value: unknown) => void;
    post.mockReturnValue(new Promise(resolve => (answer = resolve)));
    await open('ia', ctx);
    await act(async () => void confirm('Devolver para IA').onPress());
    expect(calls).toEqual([true]);
    await act(async () => answer({ data: '' }));
    expect(calls).toEqual([true, { pedido: false }, false]);
  });

  // This user may only ask for it.
  it('that the discard is still a request', async () => {
    post.mockResolvedValue({ data: '' });
    await open('discard', ctx);
    await discard(2);
    expect(calls).toEqual([true, { pedido: true }, false]);
  });

  it('that a refused action is over', async () => {
    post.mockRejectedValue(refusal(422, { error: 'x' }));
    await open('ia', ctx);
    await press('Devolver para IA');
    expect(calls).toEqual([true, false]);
  });

  it('that it is over when the account changed meanwhile', async () => {
    let answer!: (value: unknown) => void;
    post.mockReturnValue(new Promise(resolve => (answer = resolve)));
    await open('ia', ctx);
    await act(async () => void confirm('Devolver para IA').onPress());
    await act(async () => void mockStore.dispatch({ type: 'test/otherAccount' }));
    await act(async () => answer({ data: '' }));
    expect(calls).toEqual([true, false]);
  });
});

describe('AttendanceFlowProvider when the account or the user changes', () => {
  const become = (user: User) =>
    act(async () => {
      mockStore.dispatch({ type: 'test/user', user });
    });
  const answerLater = () => {
    let settle!: (answer: () => unknown) => void;
    post.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          settle = answer => {
            try {
              resolve(answer());
            } catch (error) {
              reject(error);
            }
          };
        }),
    );
    return (answer: () => unknown) => act(async () => settle(answer));
  };
  const sendWithoutWaiting = (label: string) =>
    act(async () => {
      confirm(label).onPress();
    });
  const setNova = (on: boolean) => {
    for (const account of [1, 2]) {
      mockStore.dispatch(setPreference({ key: `${SERVER}|7|${account}`, on }));
    }
  };

  describe.each([
    ['today', false, ADIAR],
    ['new', true, 'Manter lead'],
  ])('%s interface', (_, nova, label) => {
    beforeEach(() => {
      setNova(nova);
      get.mockResolvedValue({ data: { estado: 'aguardando_acao' } });
    });

    it.each([
      ['another account', { id: 7, account_id: 2 }],
      ['another user', { id: 8, account_id: 1 }],
      ['a sign-out', null],
    ])('%s closes the flow without a word', async (_case, user) => {
      const onDone = jest.fn();
      await open('adiar', { conversationId: 7, onDone });
      await type('lead viajando');
      await become(user);

      expect(modal()).toBeUndefined();
      expect(post).not.toHaveBeenCalled();
      expect(showToast).not.toHaveBeenCalled();
      expect(onDone).not.toHaveBeenCalled();
      await open('ia', { conversationId: 7 });
      expect(modal()).toBeDefined();
    });

    it('the profile loading or coming again keeps it', async () => {
      await become(null);
      await open('adiar', { conversationId: 7 });
      await type('lead viajando');
      await become({ id: 7, account_id: 1 });
      await become({ id: 7, account_id: 1, name: 'Outro nome' });
      expect(modal()!.findByType(TextInput).props.value).toBe('lead viajando');
      await become({ id: 7, account_id: 2 });
      expect(modal()).toBeUndefined();
    });

    it.each([
      ['accepted', () => ({ data: { pedido_enviado: true } })],
      [
        'refused',
        () => {
          throw refusal(422, { error: 'Responda antes.', code: 'RESPONDA_ANTES' });
        },
      ],
    ])('an answer that arrives later, %s, does nothing', async (_case, answer) => {
      const settle = answerLater();
      const request = jest.spyOn(leadReload, 'request');
      const reloadUntil = jest.spyOn(leadReload, 'reloadUntil');
      const onDone = jest.fn();
      await open('adiar', { ...button, onDone });
      await type('lead viajando');
      await sendWithoutWaiting(label);
      await become({ id: 7, account_id: 2 });
      expect(modal()).toBeUndefined();
      // A flow of the new account, which the answer must not touch.
      await open('ia', { conversationId: 9 });
      await settle(answer);

      expect(modal()).toBeDefined();
      expect(post).toHaveBeenCalledTimes(1); // not the click of the button
      for (const spy of [showToast, onDone, request, reloadUntil]) {
        expect(spy).not.toHaveBeenCalled();
      }
      request.mockRestore();
      reloadUntil.mockRestore();
    });
  });
});

describe('AttendanceFlowProvider in the new interface', () => {
  const MANTER = 'Manter lead';
  const TITULO = 'Por que você quer manter este lead?';
  const GARANTIA = [
    'O lead fica com você por 15 dias, sem cobrança.',
    'Se o cliente escrever antes disso, ele volta para você responder, e a cobrança pode abrir em seguida.',
  ];
  const PEDIDO = [
    'Este é o seu 2º pedido seguido, e a supervisão precisa aprovar.',
    'Se ela aprovar, o lead fica com você por 15 dias, sem cobrança.',
  ];
  const ERRO = 'Não foi possível executar a ação. Tente novamente.';
  const ESPERA = 'Empreendimento que o lead espera (obrigatório)';
  const lead7: AttendanceFlowContext = { conversationId: 7 };
  const lead8: AttendanceFlowContext = { conversationId: 8 };

  const LIST_URL = 'arqos/meus_leads';
  const statusUrl = (id: number) => `conversations/${id}/attendance_action/status`;
  let server: { status: (id: number) => unknown; list: () => unknown };
  const listed = (...leads: object[]) => ({
    data: { leads, meta: { total: leads.length, gerado_em: '2027-01-01T12:00:00Z' } },
  });
  const estado = (extra: object = {}) => ({ data: { estado: 'aguardando_acao', ...extra } });
  const gets = (url: string) => get.mock.calls.filter(([called]) => called === url).length;
  const deferred = () => {
    let resolve!: (value: unknown) => void;
    const promise = new Promise(done => {
      resolve = done;
    });
    return { promise, resolve };
  };

  const serve = () => {
    server = { status: () => estado(), list: () => listed() };
    get.mockImplementation(async (url: string) =>
      url === LIST_URL ? server.list() : server.status(Number(url.split('/')[1])),
    );
  };
  const turnOn = () =>
    mockStore.dispatch(setPreference({ key: interfaceKey(mockStore.getState())!, on: true }));

  beforeEach(async () => {
    serve();
    turnOn();
    await act(async () =>
      leadReload.start({
        load: () => mockStore.dispatch(fetchLeads()).unwrap(),
        interessa: () => false,
      }),
    );
    (ConversationService.fetchConversation as jest.Mock).mockClear();
  });

  const inputText = () => modal()!.findByType(TextInput).props.value;
  const pick = (value: string) =>
    act(async () => modal()!.findByType(OptionSheet).props.onSelect(value));
  const keep = async (text = 'lead viajando', ctx = lead7) => {
    await open('adiar', ctx);
    await type(text);
    await press(MANTER);
  };

  it('with it off, nothing is read and the modals are the ones of today', async () => {
    mockStore.dispatch(setPreference({ key: interfaceKey(mockStore.getState())!, on: false }));
    await open('adiar', lead7);
    expect(texts()).toEqual(
      expect.arrayContaining(['Adiar lead por 15 dias', 'Motivo do adiamento (obrigatório)']),
    );
    for (const line of [TITULO, ...GARANTIA]) expect(texts()).not.toContain(line);

    post.mockRejectedValue(refusal(422, { error: 'Responda antes.', code: 'RESPONDA_ANTES' }));
    await type('lead viajando');
    await press(ADIAR);
    expect(texts()).toContain('Responda antes.');
    expect(confirm(ADIAR).disabled).toBe(false);
    await press('Cancelar');
    await open('adiar', lead7);
    expect(inputText()).toBe('');
    await press('Cancelar');

    await open('aguardar', lead7);
    expect(texts()).not.toContain(ESPERA);
    await type('aguarda a obra');
    post.mockRejectedValue(
      refusal(422, { error: 'Há um pedido pendente.', code: 'PENDENTE_SUPERVISAO' }),
    );
    await press('Confirmar');
    expect(post).toHaveBeenLastCalledWith(
      'conversations/7/attendance_action',
      { action_type: 'aguardar_lancamento', bucket: null, motivo: 'aguarda a obra' },
      expect.anything(),
    );
    expect(modal()).toBeUndefined();
    expect(showToast).toHaveBeenLastCalledWith({ message: 'Há um pedido pendente.' });
    expect(gets(statusUrl(7))).toBe(0);
  });

  describe('Manter lead', () => {
    it('tells the guarantee', async () => {
      await open('adiar', lead7);
      expect(get).toHaveBeenCalledWith(statusUrl(7), expect.anything());
      expect(texts()).toEqual(
        expect.arrayContaining([TITULO, ...GARANTIA, 'Motivo (obrigatório)']),
      );
      expect(confirm(MANTER).disabled).toBe(true);
    });

    it('tells that the supervision must approve, instead of the guarantee', async () => {
      server.status = () => estado({ pedido_a_aprovar: 2 });
      await open('adiar', button);
      expect(texts()).toEqual(expect.arrayContaining(PEDIDO));
      for (const line of GARANTIA) expect(texts()).not.toContain(line);
    });

    it('asks for the feedback of the visit with its minimum', async () => {
      server.status = () => estado({ feedback_minimo: 20 });
      await open('adiar', lead7);
      await type('lead viajando');
      expect(texts()).toEqual(
        expect.arrayContaining([
          'Como foi a visita e por que manter o lead?',
          '13 caracteres (mínimo 20)',
        ]),
      );
      expect(confirm(MANTER).disabled).toBe(true);
    });

    it('an expired request is refused at once', async () => {
      server.status = () => estado({ pedido_vencido: 'O prazo do pedido acabou.' });
      await open('adiar', lead7);
      await type('lead viajando');
      expect(texts()).toContain('O prazo do pedido acabou.');
      for (const line of GARANTIA) expect(texts()).not.toContain(line);
      expect(confirm(MANTER).disabled).toBe(true);
    });

    it('without a status promises nothing and still sends', async () => {
      server.status = () => {
        throw refusal(500, {});
      };
      post.mockResolvedValue({ data: { pedido_enviado: true } });
      await open('adiar', lead7);
      for (const line of [...GARANTIA, ...PEDIDO]) expect(texts()).not.toContain(line);
      await type('lead viajando');
      await press(MANTER);
      expect(post).toHaveBeenCalledTimes(1);
      expect(modal()).toBeUndefined();
    });

    it('ignores the late answer of another opening, even of the same lead', async () => {
      const late = deferred();
      server.status = () => late.promise;
      await open('adiar', lead7);
      await press('Cancelar');
      server.status = () => estado();
      await open('adiar', lead7);
      await act(async () => late.resolve(estado({ pedido_vencido: 'Tarde demais.' })));

      expect(texts()).not.toContain('Tarde demais.');
      expect(texts()).toEqual(expect.arrayContaining(GARANTIA));
    });

    it('a minimum that arrives during the request is the one of a refusal without it', async () => {
      const late = deferred();
      const answer = deferred();
      server.status = () => late.promise;
      post.mockReturnValue(
        answer.promise.then(() => {
          throw refusal(422, { code: 'MOTIVO_REQUIRED', error: 'x' });
        }),
      );
      await open('adiar', lead7);
      await type('lead viajando');
      await act(async () => {
        confirm(MANTER).onPress(); // not awaited: it ends with the answer
      });
      await act(async () => late.resolve(estado({ feedback_minimo: 20 })));
      await act(async () => answer.resolve(null));
      expect(texts()).toContain('Informe um motivo com pelo menos 20 caracteres.');
    });

    it('the late status does not reach the visit modal it became', async () => {
      const late = deferred();
      server.status = () => late.promise;
      await open('adiar', lead7);
      await act(async () => modal()!.findByProps({ accessibilityRole: 'link' }).props.onPress());
      await act(async () => late.resolve(estado({ pedido_vencido: 'Tarde demais.' })));
      const adiar = tree.root
        .findAllByType(AdiarModal)
        .find(({ props }) => props.scope !== 'AGUARDAR_MODAL');
      expect(adiar!.props.visible).toBe(false);
      expect(adiar!.props.recusa).toBeUndefined();
    });
  });

  describe('notice of a kept lead', () => {
    it('a request sent to the supervision needs no list', async () => {
      post.mockResolvedValue({ data: { pedido_enviado: true } });
      await keep();
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith({ message: 'Pedido enviado à supervisão' });
    });

    it.each([
      ['lead kept', [{ display_id: 7, parado_em: 'adiados' }], 'Lead mantido por 15 dias'],
      ['lead that left', [], 'Lead mantido por 15 dias'],
      [
        'lead with a request',
        [{ display_id: 7, parado_em: null, pedido_pendente: 'adiamento' }],
        'Pedido enviado à supervisão',
      ],
    ])('the list shows a %s', async (_, leads, message) => {
      post.mockResolvedValue({ data: '' });
      server.list = () => listed(...leads);
      const onDone = jest.fn();
      await keep('lead viajando', { conversationId: 7, onDone });
      expect(modal()).toBeUndefined();
      expect(gets(LIST_URL)).toBe(2); // start and this one
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith({ message });
      expect(onDone).toHaveBeenCalledTimes(1);
    });

    it('a list from before the action is read again', async () => {
      post.mockResolvedValue({ data: '' });
      const lists = [
        listed({ display_id: 7, parado_em: null, pedido_pendente: null }),
        listed({ display_id: 7, parado_em: null, pedido_pendente: 'adiamento' }),
      ];
      server.list = () => lists.shift();
      await keep();
      expect(lists).toHaveLength(0);
      expect(showToast).toHaveBeenCalledTimes(1);
      expect(showToast).toHaveBeenCalledWith({ message: 'Pedido enviado à supervisão' });
    });

    it('says nothing when the list fails', async () => {
      post.mockResolvedValue({ data: '' });
      server.list = () => {
        throw refusal(500, {});
      };
      await keep();
      expect(modal()).toBeUndefined();
      expect(showToast).not.toHaveBeenCalled();
      expect(mockStore.getState().leads.status).toBe('erro');
    });

    it('says nothing when no list is being kept', async () => {
      post.mockResolvedValue({ data: '' });
      leadReload.stop();
      await keep();
      expect(modal()).toBeUndefined();
      expect(showToast).not.toHaveBeenCalled();
    });
  });

  describe('a refused request', () => {
    const SENTENCE = 'Responda o cliente antes de manter o lead.';
    beforeEach(() => {
      post.mockRejectedValue(refusal(422, { error: SENTENCE, code: 'RESPONDA_ANTES' }));
    });

    it('shows the sentence in place of the rule, keeps the text and is not sent again', async () => {
      const onDone = jest.fn();
      await keep('lead viajando', { conversationId: 7, onDone });
      expect(texts()).toContain(SENTENCE);
      for (const line of GARANTIA) expect(texts()).not.toContain(line);
      expect(inputText()).toBe('lead viajando');
      expect(confirm(MANTER).disabled).toBe(true);
      expect(showToast).not.toHaveBeenCalled();
      expect(onDone).not.toHaveBeenCalled();
    });

    it('brings the text back to the same lead, once', async () => {
      await keep();
      await press('Cancelar');
      await open('adiar', lead8);
      expect(inputText()).toBe('');
      await press('Cancelar');

      await open('adiar', lead7);
      expect(inputText()).toBe('lead viajando');
      expect(texts()).not.toContain(SENTENCE);
      expect(confirm(MANTER).disabled).toBe(false);
      await press('Cancelar');
      await open('adiar', lead7);
      expect(inputText()).toBe('');
    });

    it('does not bring the text to another flow or another account', async () => {
      await keep();
      await press('Cancelar');
      await open('aguardar', lead7);
      expect(inputText()).toBe('');
      await press('Cancelar');
      mockStore.dispatch({ type: 'test/otherAccount' });
      turnOn();
      await open('adiar', lead7);
      expect(texts()).toContain(TITULO);
      expect(inputText()).toBe('');
    });

    it('keeps the text when leaving for the visit', async () => {
      await keep();
      await act(async () => modal()!.findByProps({ accessibilityRole: 'link' }).props.onPress());
      await act(async () => tree.root.findByType('AgendarVisitaModal' as never).props.onCancel());
      await open('adiar', lead7);
      expect(inputText()).toBe('lead viajando');
    });

    it('does not bring the text to the interface of today', async () => {
      await keep();
      await press('Cancelar');
      mockStore.dispatch(setPreference({ key: interfaceKey(mockStore.getState())!, on: false }));
      await open('adiar', lead7);
      expect(inputText()).toBe('');
    });

    it('does not leave the text to the account that took the place', async () => {
      await keep();
      const { onCancel } = tree.root
        .findAllByType(AdiarModal)
        .find(({ props }) => props.scope !== 'AGUARDAR_MODAL')!.props;
      // The tap of a modal not rendered again yet.
      await act(async () => {
        mockStore.dispatch({ type: 'test/otherAccount' });
        onCancel('lead viajando');
      });
      turnOn();
      await open('adiar', lead7);
      expect(inputText()).toBe('');
    });

    it('says the sentence next to the buttons, out of the scroll', async () => {
      await keep();
      const alert = modal()!.findByProps({ accessibilityRole: 'alert', children: SENTENCE });
      expect(alert.props.accessibilityLiveRegion).toBe('polite');
      const scrolled = modal()!.findByType(ScrollView).findAllByType(Text);
      expect(scrolled.map(({ props }) => props.children)).not.toContain(SENTENCE);
      expect(texts().filter(text => text === SENTENCE)).toHaveLength(1);
    });

    it('a text that was not refused is not kept', async () => {
      await open('adiar', lead7);
      await type('lead viajando');
      await press('Cancelar');
      await open('adiar', lead7);
      expect(inputText()).toBe('');
    });
  });

  describe('Aguardando lançamento', () => {
    const body = (empreendimento: string) => ({
      action_type: 'aguardar_lancamento',
      bucket: null,
      motivo: 'aguarda a obra',
      empreendimento,
    });
    const sent = () => post.mock.calls[post.mock.calls.length - 1][1];

    it('requires one of the list and sends it', async () => {
      post.mockResolvedValue({ data: '' });
      await open('aguardar', lead7);
      await type('aguarda a obra');
      expect(texts()).toContain(ESPERA);
      expect(modal()!.findByType(OptionSheet).props.options).toEqual(
        ['Vista Alta', 'BLVD Alti', 'Alameda'].map(value => ({ value, label: value })),
      );
      expect(confirm('Confirmar').disabled).toBe(true);
      await pick('BLVD Alti');
      expect(confirm('Confirmar').disabled).toBe(false);
      await press('Confirmar');
      expect(sent()).toEqual(body('BLVD Alti'));
      expect(showToast).toHaveBeenCalledWith({ message: 'Lead em aguardando lançamento.' });
    });

    it('comes with the one of the server', async () => {
      post.mockResolvedValue({ data: '' });
      server.status = () => estado({ empreendimento_em_lancamento: 'Alameda' });
      await open('aguardar', lead7);
      await type('aguarda a obra');
      await press('Confirmar');
      expect(sent()).toEqual(body('Alameda'));
    });

    it('a late suggestion does not replace the choice', async () => {
      const late = deferred();
      server.status = () => late.promise;
      await open('aguardar', lead7);
      await pick('Vista Alta');
      await act(async () => late.resolve(estado({ empreendimento_em_lancamento: 'Alameda' })));
      expect(modal()!.findByType(OptionSheet).props.selected).toBe('Vista Alta');
    });

    it('the choice of one opening does not pass to the next', async () => {
      await open('aguardar', lead7);
      await pick('Vista Alta');
      await press('Cancelar');
      await open('aguardar', lead8);
      expect(modal()!.findByType(OptionSheet).props.selected).toBeNull();
    });

    it('a refused one is said until it changes', async () => {
      const RECUSADO = 'Este empreendimento não foi aceito. Escolha outro.';
      post.mockRejectedValue(refusal(422, { error: 'empreendimento' }));
      await open('aguardar', lead7);
      await pick('Alameda');
      await type('aguarda a obra');
      await press('Confirmar');
      await type('aguarda a obra nova');
      expect(texts()).toContain(RECUSADO);
      await pick('Alameda');
      expect(texts()).toContain(RECUSADO);
      await pick('Vista Alta');
      expect(texts()).not.toContain(RECUSADO);
      expect(inputText()).toBe('aguarda a obra nova');
    });

    it('any error is said out of the scroll', async () => {
      post.mockRejectedValue(refusal(422, { error: 'nao_aplicavel' }));
      await open('aguardar', lead7);
      await pick('Alameda');
      await type('aguarda a obra');
      await press('Confirmar');
      const scrolled = modal()!.findByType(ScrollView).findAllByType(Text);
      expect(scrolled.map(({ props }) => props.children)).not.toContain(ERRO);
      expect(texts().filter(text => text === ERRO)).toHaveLength(1);
      await type('aguarda a obra nova');
      expect(texts()).not.toContain(ERRO);
    });

    it.each([
      [{ error: 'empreendimento' }, 'Este empreendimento não foi aceito. Escolha outro.'],
      [{ error: 'prazo_vencido', message: 'O prazo já passou.' }, 'O prazo já passou.'],
      [{ error: 'nao_aplicavel' }, ERRO],
      [{ error: 'O prazo já passou.', code: 'prazo_vencido' }, 'O prazo já passou.'],
      [{ code: 'prazo_vencido' }, ERRO],
      [
        { error: 'O prazo de 60 dias acabou.', code: 'PRAZO_VENCIDO' },
        'O prazo de 60 dias acabou.',
      ],
      [{ error: 'Há um pedido pendente.', code: 'PENDENTE_SUPERVISAO' }, 'Há um pedido pendente.'],
    ])('refused with %j keeps the modal and says "%s"', async (data, message) => {
      post.mockRejectedValue(refusal(422, data));
      await open('aguardar', lead7);
      await pick('Alameda');
      await type('aguarda a obra');
      await press('Confirmar');
      expect(texts()).toContain(message);
      expect(inputText()).toBe('aguarda a obra');
      expect(confirm('Confirmar').disabled).toBe(false);
      expect(showToast).not.toHaveBeenCalled();
    });
  });

  it('Voltar ao atendimento confirms, sends and warns the list and the caller', async () => {
    post.mockResolvedValue({ data: '' });
    const request = jest.spyOn(leadReload, 'request');
    const onDone = jest.fn();
    await open('encerrar', { conversationId: 7, onDone });
    expect(texts()).toEqual(
      expect.arrayContaining([
        'Voltar ao atendimento?',
        'Encerra o acompanhamento desta visita. O lead continua com você.',
      ]),
    );
    await press('Voltar ao atendimento');
    expect(post).toHaveBeenCalledWith(
      'conversations/7/attendance_action',
      { action_type: 'encerrar_visita', bucket: null, motivo: null },
      expect.anything(),
    );
    expect(showToast).toHaveBeenCalledWith({ message: 'Acompanhamento da visita encerrado.' });
    expect(request).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    request.mockRestore();
  });

  it('a refused action warns neither the list nor the caller', async () => {
    post.mockRejectedValue(refusal(422, { error: 'sem_visita_vencida' }));
    const request = jest.spyOn(leadReload, 'request');
    const onDone = jest.fn();
    await open('encerrar', { conversationId: 7, onDone });
    await press('Voltar ao atendimento');
    expect(showToast).toHaveBeenCalledWith({ message: ERRO });
    expect(request).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    request.mockRestore();
  });

  it('a lead moved to the IA is not read again: it is no longer of the broker', async () => {
    post.mockResolvedValue({ data: '' });
    const replay = { item: { title: 'IA', value: 'mover_ia', frame: 'ia_confirm' }, messageId: 5 };
    const moveToIa = async () => {
      await open('ia', { conversationId: 7, replayClick: replay });
      const label = modal()!
        .findAll(node => typeof node.props.onPress === 'function' && !!node.props.text)
        .map(node => node.props.text)
        .find(text => text !== 'Cancelar');
      await press(label);
    };
    await moveToIa();
    expect(post).toHaveBeenCalledTimes(2);
    expect(ConversationService.fetchConversation).not.toHaveBeenCalled();

    mockStore.dispatch(setPreference({ key: interfaceKey(mockStore.getState())!, on: false }));
    await moveToIa();
    expect(ConversationService.fetchConversation).toHaveBeenCalledWith(7);
  });

  afterEach(() => void (mockUser = null));
  const ADMIN = { id: 7, accounts: [{ id: 1, role: 'administrator' }] };
  it.each([
    ['a lead discarded by a button is not read again either', ADMIN, true, 0],
    // By the action and by the click.
    ['one whose discard was only asked for is', null, true, 2],
    ['and so is the one discarded in the old interface', ADMIN, false, 2],
  ])('%s', async (_, user, nova, reads) => {
    mockUser = user;
    await act(async () =>
      tree.update(
        <AttendanceFlowProvider>
          <Probe />
        </AttendanceFlowProvider>,
      ),
    );
    (ConversationService.fetchConversation as jest.Mock).mockClear();
    mockStore.dispatch(setPreference({ key: interfaceKey(mockStore.getState())!, on: nova }));
    post.mockResolvedValue({ data: '' });
    const replay = { item: { title: 'Descartar', value: 'descartar', frame: 'x' }, messageId: 5 };
    await open('discard', { conversationId: 7, replayClick: replay });
    await act(async () =>
      tree.root.findByType('DiscardModal' as never).props.onSubmit({
        step: 2,
        bucket: 'descartado',
        motivoKey: 'OUTRO',
        outroText: 'sem perfil',
      }),
    );
    expect(post).toHaveBeenCalledTimes(2);
    expect(ConversationService.fetchConversation).toHaveBeenCalledTimes(reads);
  });
});
