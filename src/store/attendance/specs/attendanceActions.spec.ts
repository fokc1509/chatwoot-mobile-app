import axios from 'axios';
import { configureStore, type AnyAction, type Middleware } from '@reduxjs/toolkit';

import { ConversationService } from '@/store/conversation/conversationService';
import conversationReducer, { addConversation } from '@/store/conversation/conversationSlice';
import type { Conversation } from '@/types/Conversation';
import { attendanceActions, narrowAttendanceError } from '../attendanceActions';
import { buildDiscardBody, buildSwitchToIaBody } from '../attendanceRules';
import { AttendanceService } from '../attendanceService';
import type { AttendanceStatus } from '../attendanceTypes';

jest.mock('@/i18n', () => ({
  t: (key: string, params?: { minimo: number }) => (params ? `${key} ${params.minimo}` : key),
}));

jest.mock('../attendanceService', () => {
  const actual = jest.requireActual('../attendanceService');
  return {
    ...actual,
    AttendanceService: {
      click: jest.fn(),
      action: jest.fn(),
      status: jest.fn(),
    },
  };
});

jest.mock('@/store/conversation/conversationService', () => ({
  ConversationService: { fetchConversation: jest.fn() },
}));

const mockedService = AttendanceService as jest.Mocked<typeof AttendanceService>;
const mockedFetchConversation = ConversationService.fetchConversation as jest.Mock;

const httpError = (status: number, data?: unknown) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });

const canceledError = () => new axios.CanceledError('Ignoring response for a previous account');

const setupStore = () => {
  const dispatched: AnyAction[] = [];
  const recorder: Middleware = () => next => action => {
    dispatched.push(action as AnyAction);
    return next(action);
  };
  const store = configureStore({
    reducer: { noop: (state: null = null) => state },
    middleware: getDefault => getDefault({ serializableCheck: false }).concat(recorder),
  });
  return { store, dispatched };
};

const types = (actions: AnyAction[]) => actions.map(action => action.type);
const REFRESH = 'attendance/refreshConversation/pending';

const item = { title: 'Descartar', value: 'descartar', frame: 'discard' };

describe('attendanceActions', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockedFetchConversation.mockResolvedValue({ conversation: { id: 42 } });
  });

  it.each([
    ['another account', { id: 1, account_id: 2 }, false],
    ['another user', { id: 2, account_id: 1 }, false],
    ['nobody', null, false],
    ['the same user, read again', { id: 1, account_id: 1, name: 'x' }, true],
  ])('an answer that arrives with %s signed in', async (_, user, refreshes) => {
    const dispatched: AnyAction[] = [];
    const recorder: Middleware = () => next => action => {
      dispatched.push(action as AnyAction);
      return next(action);
    };
    const initial: { user: object | null } = { user: { id: 1, account_id: 1 } };
    const store = configureStore({
      reducer: {
        auth: (state = initial, action: AnyAction) =>
          action.type === 'test/user' ? { user: action.payload } : state,
      },
      middleware: getDefault => getDefault().concat(recorder),
    });
    const signIn = async () => {
      store.dispatch({ type: 'test/user', payload: user });
    };
    mockedService.action.mockImplementation(async () => {
      await signIn();
      return { pedidoEnviado: false };
    });
    mockedService.click.mockImplementation(signIn);
    const back = () => store.dispatch({ type: 'test/user', payload: initial.user });

    const body = buildSwitchToIaBody();
    await store.dispatch(attendanceActions.runAttendanceAction({ conversationId: 42, body }));
    expect(types(dispatched).includes(REFRESH)).toBe(refreshes);
    dispatched.length = 0;
    back();
    await store.dispatch(attendanceActions.clickOption({ conversationId: 42, item, messageId: 7 }));
    expect(types(dispatched).includes(REFRESH)).toBe(refreshes);
  });

  it.each([
    ['click', () => attendanceActions.clickOption({ conversationId: 42, item, messageId: 7 })],
    [
      'action',
      () =>
        attendanceActions.runAttendanceAction({
          conversationId: 42,
          body: buildSwitchToIaBody(),
        }),
    ],
    ['status', () => attendanceActions.fetchAttendanceStatus(42)],
  ] as const)(
    '%s canceled by an account switch rejects as canceled, without a message or a refresh',
    async (name, action) => {
      mockedService[name].mockRejectedValue(canceledError());
      const { store, dispatched } = setupStore();

      const result = await store.dispatch(action() as unknown as AnyAction);

      expect(result).toMatchObject({ error: { name: 'CanceledError' }, payload: undefined });
      expect(types(dispatched)).not.toContain(REFRESH);
    },
  );

  describe('clickOption', () => {
    it('posts the click body built from the item and refreshes the conversation', async () => {
      mockedService.click.mockResolvedValue(undefined);
      const { store, dispatched } = setupStore();

      const result = await store.dispatch(
        attendanceActions.clickOption({
          conversationId: 42,
          item,
          messageId: 7,
          frameConfirmed: true,
        }),
      );

      expect(result.type).toBe('attendance/clickOption/fulfilled');
      expect(mockedService.click).toHaveBeenCalledWith(42, {
        selected_option_label: 'Descartar',
        selected_option_value: 'descartar',
        in_reply_to: 7,
        frame_confirmed: true,
      });
      expect(types(dispatched)).toContain(REFRESH);
      expect(mockedFetchConversation).toHaveBeenCalledWith(42);
    });

    it('does not read the conversation again when told so', async () => {
      mockedService.click.mockResolvedValue(undefined);
      const { store, dispatched } = setupStore();

      await store.dispatch(
        attendanceActions.clickOption({ conversationId: 42, item, messageId: 7, refresh: false }),
      );

      expect(mockedService.click).toHaveBeenCalledTimes(1);
      expect(types(dispatched)).not.toContain(REFRESH);
    });

    it('omits frame_confirmed when not confirmed', async () => {
      mockedService.click.mockResolvedValue(undefined);
      const { store } = setupStore();

      await store.dispatch(
        attendanceActions.clickOption({ conversationId: 42, item, messageId: 7 }),
      );

      expect(mockedService.click).toHaveBeenCalledWith(42, {
        selected_option_label: 'Descartar',
        selected_option_value: 'descartar',
        in_reply_to: 7,
      });
    });

    it('rejects a 403 with the server message, without refreshing or logging out', async () => {
      mockedService.click.mockRejectedValue(httpError(403, { error: 'Sem permissão' }));
      const { store, dispatched } = setupStore();

      const result = await store.dispatch(
        attendanceActions.clickOption({ conversationId: 42, item, messageId: 7 }),
      );

      expect(result.type).toBe('attendance/clickOption/rejected');
      expect(result.payload).toEqual({ message: 'Sem permissão' });
      expect(types(dispatched)).not.toContain('auth/logout');
      expect(types(dispatched)).not.toContain(REFRESH);
    });
  });

  it('a 409 rejects the click and the action with the server sentence, marked as a conflict', async () => {
    const error = 'Este pedido de descarte foi cancelado porque a visita foi agendada.';
    mockedService.click.mockRejectedValue(httpError(409, { error }));
    mockedService.action.mockRejectedValue(
      httpError(409, { error, code: 'PEDIDO_CANCELADO_VISITA' }),
    );
    const { store, dispatched } = setupStore();

    const click = await store.dispatch(
      attendanceActions.clickOption({ conversationId: 42, item, messageId: 7 }),
    );
    const action = await store.dispatch(
      attendanceActions.runAttendanceAction({ conversationId: 42, body: buildSwitchToIaBody() }),
    );

    expect(click.payload).toEqual({ message: error, conflict: true });
    expect(action.payload).toEqual({
      code: 'PEDIDO_CANCELADO_VISITA',
      message: error,
      conflict: true,
    });
    expect(types(dispatched)).not.toContain(REFRESH);
  });

  describe('runAttendanceAction', () => {
    const body = { action_type: 'vigia_adiar' as const, bucket: null, motivo: 'cliente viajando' };

    it('posts the body and refreshes the conversation', async () => {
      mockedService.action.mockResolvedValue({ pedidoEnviado: false });
      const { store, dispatched } = setupStore();

      const result = await store.dispatch(
        attendanceActions.runAttendanceAction({ conversationId: 42, body }),
      );

      expect(result.type).toBe('attendance/runAttendanceAction/fulfilled');
      expect(mockedService.action).toHaveBeenCalledWith(42, body);
      expect(types(dispatched)).toContain(REFRESH);
    });

    it('resolves with whether the action became a request', async () => {
      mockedService.action.mockResolvedValue({ pedidoEnviado: true });
      const { store } = setupStore();

      const result = await store.dispatch(
        attendanceActions.runAttendanceAction({ conversationId: 42, body }),
      );

      expect(result.payload).toEqual({ pedidoEnviado: true });
    });

    it('rejects a 422 MOTIVO_REQUIRED with the code the modal recognizes', async () => {
      mockedService.action.mockRejectedValue(
        httpError(422, { code: 'MOTIVO_REQUIRED', error: 'motivo obrigatório' }),
      );
      const { store, dispatched } = setupStore();

      const result = await store.dispatch(
        attendanceActions.runAttendanceAction({ conversationId: 42, body }),
      );

      expect(result.type).toBe('attendance/runAttendanceAction/rejected');
      expect(result.payload).toEqual({
        code: 'MOTIVO_REQUIRED',
        message: 'ATTENDANCE.ADIAR_MODAL.MOTIVO_REQUIRED 5',
      });
      expect(types(dispatched)).not.toContain(REFRESH);
    });

    it('carries the minimum and the visit mark of a refused motive', async () => {
      const payload = async (data: object) => {
        mockedService.action.mockRejectedValue(
          httpError(422, { code: 'MOTIVO_REQUIRED', error: 'motivo obrigatório', ...data }),
        );
        const action = attendanceActions.runAttendanceAction({ conversationId: 42, body });
        return (await setupStore().store.dispatch(action)).payload;
      };

      expect(await payload({ minimo: 20, pos_visita: true })).toStrictEqual({
        code: 'MOTIVO_REQUIRED',
        message: 'ATTENDANCE.ADIAR_MODAL.MOTIVO_REQUIRED 20',
        minimo: 20,
        posVisita: true,
      });
      for (const data of [{}, { minimo: 0, pos_visita: false }, { minimo: '20' }]) {
        expect(await payload(data)).toStrictEqual({
          code: 'MOTIVO_REQUIRED',
          message: 'ATTENDANCE.ADIAR_MODAL.MOTIVO_REQUIRED 5',
        });
      }
    });

    it('carries the machine code of a 422 `error` as reason', async () => {
      mockedService.action.mockRejectedValue(httpError(422, { error: 'fora_da_grade' }));
      const { store } = setupStore();

      const result = await store.dispatch(
        attendanceActions.runAttendanceAction({ conversationId: 42, body }),
      );

      expect(result.payload).toEqual({ reason: 'fora_da_grade', message: expect.any(String) });
    });

    it('keeps the code and the server text of PENDENTE_SUPERVISAO, without reason', async () => {
      mockedService.action.mockRejectedValue(
        httpError(422, {
          error: 'Aguarde a decisão da supervisão.',
          code: 'PENDENTE_SUPERVISAO',
        }),
      );
      const { store } = setupStore();

      const result = await store.dispatch(
        attendanceActions.runAttendanceAction({ conversationId: 42, body }),
      );

      expect(result.payload).toEqual({
        code: 'PENDENTE_SUPERVISAO',
        message: 'Aguarde a decisão da supervisão.',
      });
    });

    it('marks a 422 with a sentence as refused, only for the new interface', async () => {
      const payload = async (status: number, data: object, novaInterface?: boolean) => {
        mockedService.action.mockRejectedValue(httpError(status, data));
        const action = attendanceActions.runAttendanceAction({
          conversationId: 42,
          body,
          novaInterface,
        });
        return (await setupStore().store.dispatch(action)).payload;
      };
      const sentence = { error: 'O prazo já passou.', code: 'prazo_vencido' };
      const narrowed = { message: 'O prazo já passou.', code: 'prazo_vencido' };

      expect(await payload(422, sentence, true)).toStrictEqual({ ...narrowed, recusado: true });
      expect(await payload(422, { error: 'O prazo já passou.' }, true)).toStrictEqual({
        message: 'O prazo já passou.',
        recusado: true,
      });
      expect(await payload(422, sentence)).toStrictEqual(narrowed);
      expect(await payload(403, sentence, true)).toStrictEqual(narrowed);
      for (const data of [{ error: 'nao_aplicavel' }, { code: 'prazo_vencido' }, {}]) {
        expect(await payload(422, data, true)).not.toHaveProperty('recusado');
      }
    });

    it('takes the sentence that comes with a code, only for the new interface', async () => {
      const data = { error: 'prazo_vencido', message: 'O prazo já passou.' };
      mockedService.action.mockRejectedValue(httpError(422, data));
      mockedService.click.mockRejectedValue(httpError(422, data));
      const refused = async (novaInterface?: boolean) => {
        const { store } = setupStore();
        const { runAttendanceAction, clickOption } = attendanceActions;
        const click = { conversationId: 42, item, messageId: 7, novaInterface };
        return [
          (await store.dispatch(runAttendanceAction({ conversationId: 42, body, novaInterface })))
            .payload,
          (await store.dispatch(clickOption(click))).payload,
        ];
      };
      const nova = { message: data.message, reason: 'prazo_vencido', recusado: true };
      const today = { message: 'prazo_vencido', reason: 'prazo_vencido' };
      expect(await refused(true)).toStrictEqual([nova, nova]);
      expect(await refused()).toStrictEqual([today, today]);
    });

    it('does not read again a lead handed to the IA in the new interface', async () => {
      mockedService.action.mockResolvedValue({ pedidoEnviado: false });
      const refreshed = async (payload: object) => {
        const { store, dispatched } = setupStore();
        await store.dispatch(
          attendanceActions.runAttendanceAction({
            conversationId: 42,
            body: buildSwitchToIaBody(),
            ...payload,
          }),
        );
        return types(dispatched).includes(REFRESH);
      };

      expect(await refreshed({ novaInterface: true })).toBe(false);
      expect(await refreshed({})).toBe(true);
      expect(await refreshed({ novaInterface: true, body })).toBe(true);
    });

    it.each([
      ['discarded', true, true, false],
      ['whose discard was only asked for', false, true, true],
      ['discarded in the old interface', true, false, true],
    ])('reading again a lead %s', async (_, direct, novaInterface, again) => {
      mockedService.action.mockResolvedValue({ pedidoEnviado: false });
      const { store, dispatched } = setupStore();
      const discard = { bucket: 'descartado' as const, motivo: 'sem perfil', direct };
      await store.dispatch(
        attendanceActions.runAttendanceAction({
          conversationId: 42,
          body: buildDiscardBody(discard),
          novaInterface,
        }),
      );
      expect(types(dispatched).includes(REFRESH)).toBe(again);
    });

    it('rejects a 403 with the server message and does not log out', async () => {
      mockedService.action.mockRejectedValue(httpError(403, { error: 'Papel sem permissão' }));
      const { store, dispatched } = setupStore();

      const result = await store.dispatch(
        attendanceActions.runAttendanceAction({ conversationId: 42, body }),
      );

      expect(result.payload).toEqual({ message: 'Papel sem permissão' });
      expect(types(dispatched)).not.toContain('auth/logout');
    });

    it('rejects a network error with the generic message', async () => {
      mockedService.action.mockRejectedValue(new Error('Network Error'));
      const { store } = setupStore();

      const result = await store.dispatch(
        attendanceActions.runAttendanceAction({ conversationId: 42, body }),
      );

      expect(result.payload).toEqual({ message: 'ATTENDANCE.ERROR' });
    });
  });

  describe('conversation refresh', () => {
    const body = { action_type: 'retomar_atendimento' as const, bucket: null, motivo: null };
    const messages = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const loaded = {
      id: 42,
      status: 'open',
      labels: ['aguardando'],
      customAttributes: {},
      messages,
    } as unknown as Conversation;
    // The server's show payload carries only the last message.
    const fresh = {
      ...loaded,
      status: 'pending',
      labels: ['retomado'],
      customAttributes: { visitaPreReserva: { hora: '10:30' } },
      messages: [{ id: 3 }],
    };

    const setupLoadedStore = () => {
      const store = configureStore({ reducer: { conversations: conversationReducer } });
      store.dispatch(addConversation(loaded));
      return store;
    };
    const stored = (store: ReturnType<typeof setupLoadedStore>) =>
      store.getState().conversations.entities[42];
    // The actions do not wait for the refresh.
    const settle = () => new Promise(resolve => setImmediate(resolve));

    beforeEach(() => {
      mockedService.action.mockResolvedValue({ pedidoEnviado: false });
      mockedService.click.mockResolvedValue(undefined);
      mockedFetchConversation.mockResolvedValue({ conversation: fresh });
    });

    it('refreshConversation merges the conversation and keeps the loaded messages', async () => {
      const store = setupLoadedStore();
      await store.dispatch(attendanceActions.refreshConversation(42));
      expect(mockedFetchConversation).toHaveBeenCalledWith(42);
      expect(stored(store)).toEqual({ ...fresh, messages });
    });

    it('runAttendanceAction refreshes without dropping the loaded messages', async () => {
      const store = setupLoadedStore();
      await store.dispatch(attendanceActions.runAttendanceAction({ conversationId: 42, body }));
      await settle();
      expect(stored(store)).toEqual({ ...fresh, messages });
    });

    it('clickOption refreshes without dropping the loaded messages', async () => {
      const store = setupLoadedStore();
      await store.dispatch(
        attendanceActions.clickOption({ conversationId: 42, item, messageId: 7 }),
      );
      await settle();
      expect(stored(store)).toEqual({ ...fresh, messages });
    });

    it('a failing refresh neither throws nor rejects the action', async () => {
      mockedFetchConversation.mockRejectedValue(new Error('Network Error'));
      const store = setupLoadedStore();
      await expect(
        store.dispatch(attendanceActions.refreshConversation(42)),
      ).resolves.toBeDefined();
      const result = await store.dispatch(
        attendanceActions.runAttendanceAction({ conversationId: 42, body }),
      );
      await settle();
      expect(result.type).toBe('attendance/runAttendanceAction/fulfilled');
      expect(stored(store)).toEqual(loaded);
    });
  });

  describe('fetchAttendanceStatus', () => {
    it('resolves with the raw status', async () => {
      const status: AttendanceStatus = { estado: 'countdown', deadline_at: '2026-10-19T12:00:00Z' };
      mockedService.status.mockResolvedValue(status);
      const { store } = setupStore();

      const result = await store.dispatch(attendanceActions.fetchAttendanceStatus(42));

      expect(mockedService.status).toHaveBeenCalledWith(42);
      expect(result.payload).toEqual(status);
    });

    it('rejects with the attendance error message', async () => {
      mockedService.status.mockRejectedValue(httpError(403, { error: 'Sem acesso' }));
      const { store, dispatched } = setupStore();

      const result = await store.dispatch(attendanceActions.fetchAttendanceStatus(42));

      expect(result.type).toBe('attendance/fetchAttendanceStatus/rejected');
      expect(result.payload).toEqual({ message: 'Sem acesso' });
      expect(types(dispatched)).not.toContain('auth/logout');
    });
  });
});

describe('narrowAttendanceError', () => {
  it('keeps an AttendanceError rejection payload (message and code)', () => {
    expect(narrowAttendanceError({ message: 'sem permissao' })).toEqual({
      message: 'sem permissao',
    });
    expect(narrowAttendanceError({ code: 'MOTIVO_REQUIRED', message: 'curto' })).toEqual({
      code: 'MOTIVO_REQUIRED',
      message: 'curto',
    });
  });

  it('keeps a non-empty reason', () => {
    expect(narrowAttendanceError({ reason: 'linha_ia', message: 'x' })).toEqual({
      reason: 'linha_ia',
      message: 'x',
    });
    expect(narrowAttendanceError({ reason: '', message: 'x' })).toEqual({ message: 'x' });
  });

  it('keeps the conflict mark only when it is true', () => {
    expect(narrowAttendanceError({ message: 'x', conflict: true })).toEqual({
      message: 'x',
      conflict: true,
    });
    expect(narrowAttendanceError({ message: 'x', conflict: 'yes' })).toStrictEqual({
      message: 'x',
    });
  });

  it('keeps only a valid minimum and a true visit mark', () => {
    const learned = { message: 'x', minimo: 20, posVisita: true };
    expect(narrowAttendanceError(learned)).toStrictEqual(learned);
    for (const minimo of [undefined, 0, -1, 2.5, '20']) {
      expect(narrowAttendanceError({ message: 'x', minimo, posVisita: 1 })).toStrictEqual({
        message: 'x',
      });
    }
  });

  it('keeps the refused mark only when it is true', () => {
    const refused = { message: 'x', recusado: true };
    expect(narrowAttendanceError(refused)).toStrictEqual(refused);
    expect(narrowAttendanceError({ message: 'x', recusado: 'yes' })).toStrictEqual({
      message: 'x',
    });
  });

  it('falls back to the generic error for anything else', () => {
    expect(narrowAttendanceError(new Error('boom'))).toEqual({ message: 'ATTENDANCE.ERROR' });
    expect(narrowAttendanceError({ name: 'TypeError', message: 'x is undefined' })).toEqual({
      message: 'ATTENDANCE.ERROR',
    });
    expect(narrowAttendanceError(undefined)).toEqual({ message: 'ATTENDANCE.ERROR' });
    expect(narrowAttendanceError('oops')).toEqual({ message: 'ATTENDANCE.ERROR' });
    expect(narrowAttendanceError({ message: '' })).toEqual({ message: 'ATTENDANCE.ERROR' });
  });
});
