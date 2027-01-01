import type { AttendanceStatus, MessageOptionItem } from '@/store/attendance/attendanceTypes';
import type { Lead } from '@/store/lead/leadTypes';
import {
  INITIAL_DISCARD_FORM,
  INITIAL_FLOW_SESSION,
  adiarValid,
  avisoDoManter,
  discardGoBack,
  discardPickBucket,
  discardStepValid,
  flowActionBody,
  flowInputValid,
  flowOutcome,
  flowSessionReducer,
  isDiscardRequestMode,
  manterNaLista,
  resolveDiscardMotivo,
  soPediuDescarte,
  submitFlow,
  successMessageKey,
  type AttendanceFlow,
  type AttendanceFlowContext,
  type DiscardFormState,
  type FlowDeps,
  type FlowSession,
} from '../attendanceFlowViewModel';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('@/i18n', () => ({
  __esModule: true,
  default: {
    t: (key: string, params?: { minimo: number }) => (params ? `${key} ${params.minimo}` : key),
  },
}));

const item: MessageOptionItem = { title: 'Adiar', value: 'adiar', frame: 'adiar_modal' };

const visita = { data: '2026-12-30', hora: '10:30', empreendimento: 'Alameda' };

const makeDeps = (
  overrides: Partial<FlowDeps> = {},
): FlowDeps & {
  runAction: jest.Mock;
  clickOption: jest.Mock;
} =>
  ({
    runAction: jest.fn().mockResolvedValue({ pedidoEnviado: false }),
    clickOption: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  }) as FlowDeps & { runAction: jest.Mock; clickOption: jest.Mock };

const openSession = (
  flow: AttendanceFlow,
  ctx: AttendanceFlowContext = { conversationId: 7 },
  canDirect = true,
): FlowSession => flowSessionReducer(INITIAL_FLOW_SESSION, { type: 'open', flow, ctx, canDirect });

const discardForm = (overrides: Partial<DiscardFormState> = {}): DiscardFormState => ({
  ...INITIAL_DISCARD_FORM,
  step: 2,
  bucket: 'descartado',
  motivoKey: 'NAO_RESPONDE',
  ...overrides,
});

describe('discard form', () => {
  it('step 1 needs a bucket', () => {
    expect(discardStepValid(1, INITIAL_DISCARD_FORM)).toBe(false);
    expect(discardStepValid(1, { ...INITIAL_DISCARD_FORM, bucket: 'reativacao' })).toBe(true);
  });

  it('step 2 needs a motivo', () => {
    expect(discardStepValid(2, discardForm({ motivoKey: null }))).toBe(false);
    expect(discardStepValid(2, discardForm())).toBe(true);
  });

  it('"Outro" requires non-blank text', () => {
    expect(discardStepValid(2, discardForm({ motivoKey: 'OUTRO', outroText: '' }))).toBe(false);
    expect(discardStepValid(2, discardForm({ motivoKey: 'OUTRO', outroText: '   ' }))).toBe(false);
    expect(discardStepValid(2, discardForm({ motivoKey: 'OUTRO', outroText: 'x' }))).toBe(true);
  });

  it('resolves the canonical pt-BR value, or the trimmed "Outro" text', () => {
    expect(resolveDiscardMotivo(discardForm({ motivoKey: 'SEM_INTERESSE_REGIAO' }))).toBe(
      'Não tem interesse na região',
    );
    expect(
      resolveDiscardMotivo(discardForm({ motivoKey: 'OUTRO', outroText: '  mudou de cidade ' })),
    ).toBe('mudou de cidade');
    expect(resolveDiscardMotivo(discardForm({ motivoKey: null }))).toBeNull();
  });

  it('picking a bucket goes to step 2 with a clean motivo', () => {
    const next = discardPickBucket(
      discardForm({ motivoKey: 'OUTRO', outroText: 'antigo', bucket: 'descartado' }),
      'reativacao',
    );
    expect(next).toEqual({ step: 2, bucket: 'reativacao', motivoKey: null, outroText: '' });
  });

  it('going back returns to step 1 keeping the bucket', () => {
    expect(discardGoBack(discardForm())).toEqual({ ...discardForm(), step: 1 });
  });
});

describe('adiarValid', () => {
  it('requires at least 5 characters after trim', () => {
    expect(adiarValid('abcd')).toBe(false);
    expect(adiarValid('  abcd   ')).toBe(false);
    expect(adiarValid('abcde')).toBe(true);
    expect(adiarValid('')).toBe(false);
  });
});

describe('isDiscardRequestMode', () => {
  it('is request mode without direct permission or on the legacy flow', () => {
    expect(isDiscardRequestMode('discard', true)).toBe(false);
    expect(isDiscardRequestMode('discard', false)).toBe(true);
    expect(isDiscardRequestMode('discard_request_legacy', true)).toBe(true);
  });
});

describe('flowActionBody', () => {
  it('discard with direct permission sends discard', () => {
    expect(flowActionBody('discard', { discard: discardForm() }, true)).toEqual({
      action_type: 'discard',
      bucket: 'descartado',
      motivo: 'Não responde',
    });
  });

  it('discard without direct permission sends request_discard', () => {
    expect(flowActionBody('discard', { discard: discardForm() }, false)).toEqual({
      action_type: 'request_discard',
      bucket: 'descartado',
      motivo: 'Não responde',
    });
  });

  it('discard_request_legacy sends suggest_discard regardless of permission', () => {
    for (const canDirect of [true, false]) {
      expect(
        flowActionBody(
          'discard_request_legacy',
          { discard: discardForm({ motivoKey: 'OUTRO', outroText: ' caro ' }) },
          canDirect,
        ),
      ).toEqual({ action_type: 'suggest_discard', bucket: 'descartado', motivo: 'caro' });
    }
  });

  it('adiar sends vigia_adiar with the trimmed motivo', () => {
    expect(flowActionBody('adiar', { adiarMotivo: '  depois do dia 15 ' }, true)).toEqual({
      action_type: 'vigia_adiar',
      bucket: null,
      motivo: 'depois do dia 15',
    });
  });

  it('ia sends switch_to_ia; enviar_msg sends no action', () => {
    expect(flowActionBody('ia', {}, true)).toEqual({
      action_type: 'switch_to_ia',
      bucket: null,
      motivo: null,
    });
    expect(flowActionBody('enviar_msg', {}, true)).toBeNull();
  });

  it('agendar sends agendar_visita with the three visit fields', () => {
    expect(flowActionBody('agendar', { visita }, true)).toEqual({
      action_type: 'agendar_visita',
      bucket: null,
      motivo: null,
      data: '2026-12-30',
      hora: '10:30',
      empreendimento: 'Alameda',
    });
  });

  it('aguardar sends aguardar_lancamento with the trimmed motivo', () => {
    expect(flowActionBody('aguardar', { aguardarMotivo: '  espera a Alameda ' }, true)).toEqual({
      action_type: 'aguardar_lancamento',
      bucket: null,
      motivo: 'espera a Alameda',
    });
  });

  it('retomar sends retomar_atendimento', () => {
    expect(flowActionBody('retomar', {}, true)).toEqual({
      action_type: 'retomar_atendimento',
      bucket: null,
      motivo: null,
    });
  });
});

describe('flowInputValid', () => {
  it('validates per flow', () => {
    expect(flowInputValid('discard', {})).toBe(false);
    expect(flowInputValid('discard', { discard: discardForm({ step: 1 }) })).toBe(false);
    expect(flowInputValid('discard', { discard: discardForm() })).toBe(true);
    expect(flowInputValid('adiar', { adiarMotivo: 'abcd' })).toBe(false);
    expect(flowInputValid('adiar', { adiarMotivo: 'abcde' })).toBe(true);
    expect(flowInputValid('ia', {})).toBe(true);
    expect(flowInputValid('enviar_msg', {})).toBe(true);
    expect(flowInputValid('agendar', {})).toBe(false);
    expect(flowInputValid('agendar', { visita: { ...visita, hora: '' } })).toBe(false);
    expect(flowInputValid('agendar', { visita })).toBe(true);
    expect(flowInputValid('aguardar', {})).toBe(false);
    expect(flowInputValid('aguardar', { aguardarMotivo: 'abcd' })).toBe(false);
    expect(flowInputValid('aguardar', { aguardarMotivo: 'abcde' })).toBe(true);
    expect(flowInputValid('retomar', {})).toBe(true);
  });
});

describe('successMessageKey', () => {
  it('maps the resolved action to the web success copy', () => {
    const key = (flow: AttendanceFlow, canDirect = true) =>
      successMessageKey(
        flow,
        flowActionBody(
          flow,
          { discard: discardForm(), adiarMotivo: 'abcde', aguardarMotivo: 'abcde', visita },
          canDirect,
        ),
      );
    expect(key('discard')).toBe('ATTENDANCE.DISCARD_MODAL.SUCCESS');
    expect(key('discard', false)).toBe('ATTENDANCE.DISCARD_MODAL.REQUEST_SUCCESS');
    expect(key('discard_request_legacy')).toBe('ATTENDANCE.DISCARD_MODAL.SUGGEST_SUCCESS');
    expect(key('adiar')).toBe('ATTENDANCE.ADIAR_MODAL.SUCCESS');
    expect(key('ia')).toBe('ATTENDANCE.IA_CONFIRM.SUCCESS');
    expect(key('enviar_msg')).toBe('ATTENDANCE.ENVIAR_MSG_CONFIRM.SUCCESS');
    expect(key('agendar')).toBe('ATTENDANCE.AGENDAR_MODAL.SUCCESS');
    expect(key('aguardar')).toBe('ATTENDANCE.AGUARDAR_MODAL.SUCCESS');
    expect(key('retomar')).toBe('ATTENDANCE.RETOMAR_CONFIRM.SUCCESS');
  });
});

describe('flowSessionReducer', () => {
  it('open stores the flow, context and request mode', () => {
    const session = openSession('discard', { conversationId: 3 }, false);
    expect(session).toEqual({
      active: {
        flow: 'discard',
        ctx: { conversationId: 3 },
        requestMode: true,
        minimo: 5,
        posVisita: false,
      },
      submitting: false,
      error: null,
    });
  });

  it('cancel clears the session', () => {
    expect(flowSessionReducer(openSession('ia'), { type: 'cancel' })).toEqual(INITIAL_FLOW_SESSION);
  });

  it('cancel and open are ignored while submitting', () => {
    const submitting = flowSessionReducer(openSession('adiar'), { type: 'submit' });
    expect(submitting.submitting).toBe(true);
    expect(flowSessionReducer(submitting, { type: 'cancel' })).toBe(submitting);
    expect(
      flowSessionReducer(submitting, {
        type: 'open',
        flow: 'ia',
        ctx: { conversationId: 9 },
        canDirect: true,
      }),
    ).toBe(submitting);
  });

  it('open is ignored while another flow is active', () => {
    const active = openSession('discard', { conversationId: 3 });
    expect(
      flowSessionReducer(active, {
        type: 'open',
        flow: 'ia',
        ctx: { conversationId: 9 },
        canDirect: true,
      }),
    ).toBe(active);
  });

  it('submit is a no-op without an active flow or while one is in flight', () => {
    expect(flowSessionReducer(INITIAL_FLOW_SESSION, { type: 'submit' })).toBe(INITIAL_FLOW_SESSION);
    const submitting = flowSessionReducer(openSession('ia'), { type: 'submit' });
    expect(flowSessionReducer(submitting, { type: 'submit' })).toBe(submitting);
  });

  it('finish closes or keeps the flow with an inline error', () => {
    const submitting = flowSessionReducer(openSession('adiar'), { type: 'submit' });
    expect(
      flowSessionReducer(submitting, {
        type: 'finish',
        outcome: { close: true, toast: 'ok', inlineError: null },
      }),
    ).toEqual(INITIAL_FLOW_SESSION);
    expect(
      flowSessionReducer(submitting, {
        type: 'finish',
        outcome: { close: false, toast: null, inlineError: 'curto' },
      }),
    ).toEqual({ ...submitting, submitting: false, error: 'curto' });
  });

  it('clearError drops the inline error', () => {
    const withError = { ...openSession('adiar'), error: 'x' };
    expect(flowSessionReducer(withError, { type: 'clearError' }).error).toBeNull();
  });

  it('switch moves an open adiar to another flow, dropping the replay click', () => {
    const adiar = {
      ...openSession('adiar', { conversationId: 7, replayClick: { item, messageId: 1 } }),
      error: 'curto',
    };
    const next = flowSessionReducer(adiar, { type: 'switch', flow: 'agendar' });
    expect(next.active?.flow).toBe('agendar');
    expect(next.active?.ctx).toStrictEqual({ conversationId: 7 });
    expect(next.submitting).toBe(false);
    expect(next.error).toBeNull();
  });

  describe('minimum learned from a refused motive', () => {
    const learned = flowSessionReducer(
      flowSessionReducer(openSession('adiar'), { type: 'submit' }),
      {
        type: 'finish',
        outcome: {
          close: false,
          toast: null,
          inlineError: 'curto',
          minimo: 20,
          posVisita: true,
        },
      },
    );

    it('is kept while typing and through another error', () => {
      expect(learned).toMatchObject({ error: 'curto', active: { minimo: 20, posVisita: true } });
      const typed = flowSessionReducer(learned, { type: 'clearError' });
      expect(typed).toMatchObject({ error: null, active: { minimo: 20, posVisita: true } });
      const failed = flowSessionReducer(flowSessionReducer(typed, { type: 'submit' }), {
        type: 'finish',
        outcome: { close: false, toast: null, inlineError: 'sem rede' },
      });
      expect(failed.active).toMatchObject({ minimo: 20, posVisita: true });
    });

    it('is forgotten by a new opening and by a switch of flow', () => {
      const closed = flowSessionReducer(learned, { type: 'cancel' });
      const reopened = flowSessionReducer(closed, {
        type: 'open',
        flow: 'adiar',
        ctx: { conversationId: 7 },
        canDirect: true,
      });
      const switched = flowSessionReducer(learned, { type: 'switch', flow: 'aguardar' });
      for (const { active } of [reopened, switched]) {
        expect(active).toMatchObject({ minimo: 5, posVisita: false });
      }
    });

    it('validates the next submit', async () => {
      const deps = makeDeps();
      const session = flowSessionReducer(learned, { type: 'clearError' });
      expect(await submitFlow(deps, session, { adiarMotivo: 'a'.repeat(19) })).toEqual({
        status: 'invalid',
      });
      expect(deps.runAction).not.toHaveBeenCalled();
      expect(await submitFlow(deps, session, { adiarMotivo: 'a'.repeat(20) })).toMatchObject({
        status: 'success',
      });
    });
  });

  it('switch is ignored while submitting, from another flow or with none open', () => {
    const submitting = flowSessionReducer(openSession('adiar'), { type: 'submit' });
    for (const state of [submitting, openSession('ia'), INITIAL_FLOW_SESSION]) {
      expect(flowSessionReducer(state, { type: 'switch', flow: 'agendar' })).toBe(state);
    }
  });
});

describe('submitFlow', () => {
  it('cancel at any step sends nothing', async () => {
    const flows: AttendanceFlow[] = [
      'discard',
      'adiar',
      'ia',
      'enviar_msg',
      'discard_request_legacy',
    ];
    for (const flow of flows) {
      const deps = makeDeps();
      const cancelled = flowSessionReducer(
        openSession(flow, { conversationId: 7, replayClick: { item, messageId: 1 } }),
        { type: 'cancel' },
      );
      const result = await submitFlow(deps, cancelled, {
        discard: discardForm(),
        adiarMotivo: 'abcde',
      });
      expect(result).toBeNull();
      expect(deps.runAction).not.toHaveBeenCalled();
      expect(deps.clickOption).not.toHaveBeenCalled();
    }
  });

  it('does nothing while a submit is already in flight', async () => {
    const deps = makeDeps();
    const submitting = flowSessionReducer(openSession('ia'), { type: 'submit' });
    expect(await submitFlow(deps, submitting, {})).toBeNull();
    expect(deps.runAction).not.toHaveBeenCalled();
  });

  it('invalid input sends nothing', async () => {
    const deps = makeDeps();
    expect(await submitFlow(deps, openSession('adiar'), { adiarMotivo: 'abcd' })).toEqual({
      status: 'invalid',
    });
    expect(
      await submitFlow(deps, openSession('discard'), {
        discard: discardForm({ motivoKey: 'OUTRO', outroText: ' ' }),
      }),
    ).toEqual({ status: 'invalid' });
    expect(deps.runAction).not.toHaveBeenCalled();
    expect(deps.clickOption).not.toHaveBeenCalled();
  });

  it('runs the action then replays the click with frameConfirmed', async () => {
    const calls: string[] = [];
    const deps = makeDeps({
      runAction: jest.fn(async () => {
        calls.push('action');
        return { pedidoEnviado: false };
      }),
      clickOption: jest.fn(async () => {
        calls.push('click');
      }),
    });
    const session = openSession('adiar', {
      conversationId: 7,
      replayClick: { item, messageId: 55 },
    });
    const result = await submitFlow(deps, session, { adiarMotivo: ' retomar dia 15 ' });
    expect(calls).toEqual(['action', 'click']);
    expect(deps.runAction).toHaveBeenCalledWith(7, {
      action_type: 'vigia_adiar',
      bucket: null,
      motivo: 'retomar dia 15',
      in_reply_to: 55,
    });
    expect(deps.clickOption).toHaveBeenCalledWith({
      conversationId: 7,
      item,
      messageId: 55,
      frameConfirmed: true,
    });
    expect(result).toEqual({ status: 'success', messageKey: 'ATTENDANCE.ADIAR_MODAL.SUCCESS' });
  });

  it('a kept lead that became a request says so, and still replays the click', async () => {
    const deps = makeDeps({ runAction: jest.fn().mockResolvedValue({ pedidoEnviado: true }) });
    const ctx = { conversationId: 7, replayClick: { item, messageId: 55 } };
    expect(
      await submitFlow(deps, openSession('adiar', ctx), { adiarMotivo: 'retomar dia 15' }),
    ).toEqual({ status: 'success', messageKey: 'ATTENDANCE.ADIAR_MODAL.PEDIDO_ENVIADO' });
    expect(deps.clickOption).toHaveBeenCalledTimes(1);
  });

  it('other actions ignore the request flag', async () => {
    const deps = makeDeps({ runAction: jest.fn().mockResolvedValue({ pedidoEnviado: true }) });
    expect(
      await submitFlow(deps, openSession('aguardar'), { aguardarMotivo: 'espera a Alameda' }),
    ).toEqual({ status: 'success', messageKey: 'ATTENDANCE.AGUARDAR_MODAL.SUCCESS' });
    expect(await submitFlow(deps, openSession('ia'), {})).toEqual({
      status: 'success',
      messageKey: 'ATTENDANCE.IA_CONFIRM.SUCCESS',
    });
  });

  it('agendar books the visit before replaying the click', async () => {
    const calls: string[] = [];
    const deps = makeDeps({
      runAction: jest.fn(async () => {
        calls.push('action');
        return { pedidoEnviado: false };
      }),
      clickOption: jest.fn(async () => {
        calls.push('click');
      }),
    });
    const session = openSession('agendar', {
      conversationId: 7,
      replayClick: { item, messageId: 55 },
    });
    const result = await submitFlow(deps, session, { visita });
    expect(calls).toEqual(['action', 'click']);
    expect(deps.clickOption).toHaveBeenCalledWith(
      expect.objectContaining({ frameConfirmed: true }),
    );
    expect(result).toEqual({ status: 'success', messageKey: 'ATTENDANCE.AGENDAR_MODAL.SUCCESS' });
  });

  it('a refused visit skips the replay and returns the reason', async () => {
    const error = { reason: 'fora_da_grade', message: 'fora_da_grade' };
    const deps = makeDeps({ runAction: jest.fn().mockRejectedValue(error) });
    const session = openSession('agendar', {
      conversationId: 7,
      replayClick: { item, messageId: 55 },
    });
    expect(await submitFlow(deps, session, { visita })).toEqual({ status: 'error', ...error });
    expect(deps.clickOption).not.toHaveBeenCalled();
  });

  it('a button of a cancelled request is refused before the action, and the click is not sent', async () => {
    const error = { code: 'PEDIDO_CANCELADO_VISITA', message: 'Pedido cancelado.', conflict: true };
    const deps = makeDeps({ runAction: jest.fn().mockRejectedValue(error) });
    const session = openSession('discard', {
      conversationId: 7,
      replayClick: { item, messageId: 55 },
    });
    expect(await submitFlow(deps, session, { discard: discardForm() })).toEqual({
      status: 'error',
      ...error,
    });
    expect(deps.runAction).toHaveBeenCalledWith(7, expect.objectContaining({ in_reply_to: 55 }));
    expect(deps.clickOption).not.toHaveBeenCalled();
  });

  it('without replayClick only the action runs', async () => {
    const deps = makeDeps();
    const result = await submitFlow(deps, openSession('discard', { conversationId: 7 }, false), {
      discard: discardForm(),
    });
    expect(deps.runAction.mock.calls[0][1]).toStrictEqual({
      action_type: 'request_discard',
      bucket: 'descartado',
      motivo: 'Não responde',
    });
    expect(deps.clickOption).not.toHaveBeenCalled();
    expect(result).toEqual({
      status: 'success',
      messageKey: 'ATTENDANCE.DISCARD_MODAL.REQUEST_SUCCESS',
    });
  });

  it('enviar_msg only replays the click (no attendance action)', async () => {
    const deps = makeDeps();
    const sendItem = { title: 'Enviar msg', value: 'enviar_msg' };
    const result = await submitFlow(
      deps,
      openSession('enviar_msg', {
        conversationId: 7,
        replayClick: { item: sendItem, messageId: 2 },
      }),
      {},
    );
    expect(deps.runAction).not.toHaveBeenCalled();
    expect(deps.clickOption).toHaveBeenCalledWith({
      conversationId: 7,
      item: sendItem,
      messageId: 2,
      frameConfirmed: true,
    });
    expect(result).toEqual({
      status: 'success',
      messageKey: 'ATTENDANCE.ENVIAR_MSG_CONFIRM.SUCCESS',
    });
  });

  it('a failed action skips the replay and returns the error', async () => {
    const deps = makeDeps({
      runAction: jest.fn().mockRejectedValue({ code: 'MOTIVO_REQUIRED', message: 'curto' }),
    });
    const result = await submitFlow(
      deps,
      openSession('adiar', { conversationId: 7, replayClick: { item, messageId: 1 } }),
      { adiarMotivo: 'abcde' },
    );
    expect(deps.clickOption).not.toHaveBeenCalled();
    expect(result).toEqual({ status: 'error', code: 'MOTIVO_REQUIRED', message: 'curto' });
  });

  it('an unexpected rejection falls back to the generic error', async () => {
    const deps = makeDeps({ runAction: jest.fn().mockRejectedValue(new Error('boom')) });
    expect(await submitFlow(deps, openSession('ia'), {})).toEqual({
      status: 'error',
      message: 'ATTENDANCE.ERROR',
    });
  });

  it('a request canceled by an account switch closes silently and skips the click', async () => {
    const deps = makeDeps({
      runAction: jest.fn().mockRejectedValue({ name: 'CanceledError', message: 'canceled' }),
    });
    const session = openSession('adiar', {
      conversationId: 7,
      replayClick: { item, messageId: 9 },
    });
    const result = await submitFlow(deps, session, { adiarMotivo: 'retomar dia 15' });
    expect(result).toEqual({ status: 'canceled' });
    expect(deps.clickOption).not.toHaveBeenCalled();
    expect(flowOutcome('adiar', { status: 'canceled' })).toEqual({
      close: true,
      toast: null,
      inlineError: null,
    });
  });

  it('a serialized thunk crash also falls back to the generic error', async () => {
    const deps = makeDeps({
      runAction: jest.fn().mockRejectedValue({ name: 'TypeError', message: 'x is undefined' }),
    });
    expect(await submitFlow(deps, openSession('ia'), {})).toEqual({
      status: 'error',
      message: 'ATTENDANCE.ERROR',
    });
  });
});

describe('flowOutcome', () => {
  it('success closes and toasts the translated message', () => {
    expect(
      flowOutcome('discard', { status: 'success', messageKey: 'ATTENDANCE.DISCARD_MODAL.SUCCESS' }),
    ).toEqual({ close: true, toast: 'ATTENDANCE.DISCARD_MODAL.SUCCESS', inlineError: null });
  });

  it('adiar errors stay in the modal (MOTIVO_REQUIRED inline)', () => {
    expect(
      flowOutcome('adiar', { status: 'error', code: 'MOTIVO_REQUIRED', message: 'server' }),
    ).toEqual({
      close: false,
      toast: null,
      inlineError: 'ATTENDANCE.ADIAR_MODAL.MOTIVO_REQUIRED 5',
    });
    expect(flowOutcome('adiar', { status: 'error', message: 'Sem permissão' })).toEqual({
      close: false,
      toast: null,
      inlineError: 'Sem permissão',
    });
  });

  it('a refused motive shows and hands over the minimum of the server', () => {
    const refused = {
      status: 'error',
      code: 'MOTIVO_REQUIRED',
      message: 'server',
      minimo: 20,
      posVisita: true,
    } as const;
    const outcome = (scope: string) => ({
      close: false,
      toast: null,
      inlineError: `ATTENDANCE.${scope}.MOTIVO_REQUIRED 20`,
      minimo: 20,
      posVisita: true,
    });
    expect(flowOutcome('adiar', refused)).toEqual(outcome('ADIAR_MODAL'));
    expect(flowOutcome('aguardar', refused)).toEqual(outcome('AGUARDAR_MODAL'));
  });

  it('without a minimum of the server, a refused motive shows the one in force', () => {
    const refused = { status: 'error', code: 'MOTIVO_REQUIRED', message: 'server' } as const;
    expect(flowOutcome('adiar', refused, { minimo: 20 }).inlineError).toBe(
      'ATTENDANCE.ADIAR_MODAL.MOTIVO_REQUIRED 20',
    );
    expect(flowOutcome('aguardar', refused, { minimo: 12 }).inlineError).toBe(
      'ATTENDANCE.AGUARDAR_MODAL.MOTIVO_REQUIRED 12',
    );
  });

  it('other flows close and toast the error', () => {
    for (const flow of ['discard', 'ia', 'enviar_msg', 'discard_request_legacy'] as const) {
      expect(flowOutcome(flow, { status: 'error', message: 'Sem permissão' })).toEqual({
        close: true,
        toast: 'Sem permissão',
        inlineError: null,
      });
    }
  });

  it('a conflict closes and toasts the server sentence in every flow', () => {
    const flows: AttendanceFlow[] = [
      'discard',
      'discard_request_legacy',
      'adiar',
      'ia',
      'enviar_msg',
      'agendar',
      'aguardar',
      'retomar',
    ];
    for (const flow of flows) {
      expect(
        flowOutcome(flow, { status: 'error', message: 'Pedido cancelado.', conflict: true }),
      ).toEqual({ close: true, toast: 'Pedido cancelado.', inlineError: null });
    }
  });

  it('agendar refusals stay in the modal with the copy of the reason', () => {
    const outcome = (result: { reason?: string; message: string }) =>
      flowOutcome('agendar', { status: 'error', ...result });
    const inline = (inlineError: string) => ({ close: false, toast: null, inlineError });
    expect(outcome({ reason: 'fora_da_grade', message: 'fora_da_grade' })).toEqual(
      inline('ATTENDANCE.AGENDAR_MODAL.ERRORS.FORA_DA_GRADE'),
    );
    expect(outcome({ reason: 'xyz', message: 'xyz' })).toEqual(inline('ATTENDANCE.ERROR'));
    expect(outcome({ message: 'Sem permissão' })).toEqual(inline('Sem permissão'));
  });

  it('aguardar closes only when the supervisor decision is pending', () => {
    expect(
      flowOutcome('aguardar', {
        status: 'error',
        code: 'PENDENTE_SUPERVISAO',
        message: 'Aguarde',
      }),
    ).toEqual({ close: true, toast: 'Aguarde', inlineError: null });
    expect(
      flowOutcome('aguardar', { status: 'error', code: 'MOTIVO_REQUIRED', message: 'm' }),
    ).toEqual({
      close: false,
      toast: null,
      inlineError: 'ATTENDANCE.AGUARDAR_MODAL.MOTIVO_REQUIRED 5',
    });
    expect(flowOutcome('aguardar', { status: 'error', message: 'Sem permissão' })).toEqual({
      close: false,
      toast: null,
      inlineError: 'Sem permissão',
    });
  });

  it('retomar closes and toasts the error', () => {
    expect(flowOutcome('retomar', { status: 'error', message: 'Falhou.' })).toEqual({
      close: true,
      toast: 'Falhou.',
      inlineError: null,
    });
  });

  it('a bare machine code is never shown by the new flows', () => {
    const error = { status: 'error', reason: 'nao_aplicavel', message: 'nao_aplicavel' } as const;
    const inline = { close: false, toast: null, inlineError: 'ATTENDANCE.ERROR' };
    const toast = { close: true, toast: 'ATTENDANCE.ERROR', inlineError: null };
    expect(flowOutcome('aguardar', error)).toEqual(inline);
    expect(flowOutcome('agendar', error)).toEqual(inline);
    expect(flowOutcome('retomar', error)).toEqual(toast);
    expect(flowOutcome('aguardar', { ...error, code: 'PENDENTE_SUPERVISAO' })).toEqual(toast);
  });

  it('invalid input keeps the modal open silently', () => {
    expect(flowOutcome('adiar', { status: 'invalid' })).toEqual({
      close: false,
      toast: null,
      inlineError: null,
    });
  });
});

describe('owner of the flow (user and account)', () => {
  const open = (dono: string | null): FlowSession =>
    flowSessionReducer(INITIAL_FLOW_SESSION, {
      type: 'open',
      flow: 'adiar',
      ctx: { conversationId: 7 },
      canDirect: true,
      dono,
    });
  const now = (session: FlowSession, dono: string | null) =>
    flowSessionReducer(session, { type: 'dono', dono });

  it('closes when it changes, even while submitting', () => {
    const session = open('7|1');
    for (const dono of ['7|2', '8|1', null]) {
      expect(now(session, dono)).toBe(INITIAL_FLOW_SESSION);
      expect(now(flowSessionReducer(session, { type: 'submit' }), dono)).toBe(INITIAL_FLOW_SESSION);
    }
  });

  it('stays while it is the same, and through the first load of the profile', () => {
    const session = open('7|1');
    expect(now(session, '7|1')).toBe(session);
    const loaded = now(open(null), '7|1');
    expect(loaded.active).toMatchObject({ flow: 'adiar', dono: '7|1' });
    expect(now(loaded, '7|2')).toBe(INITIAL_FLOW_SESSION);
  });

  it('is kept on the way to the visit', () => {
    const visit = flowSessionReducer(open('7|1'), { type: 'switch', flow: 'agendar' });
    expect(now(visit, '7|1')).toBe(visit);
    expect(now(visit, '7|2')).toBe(INITIAL_FLOW_SESSION);
  });

  it('does nothing with no flow open', () => {
    expect(now(INITIAL_FLOW_SESSION, '7|1')).toBe(INITIAL_FLOW_SESSION);
  });
});

describe('encerrar (Voltar ao atendimento)', () => {
  it('sends encerrar_visita without input and has its own success copy', async () => {
    const deps = makeDeps();
    expect(await submitFlow(deps, openSession('encerrar'), {})).toEqual({
      status: 'success',
      messageKey: 'ATTENDANCE.ENCERRAR_VISITA_CONFIRM.SUCCESS',
    });
    expect(deps.runAction).toHaveBeenCalledWith(7, {
      action_type: 'encerrar_visita',
      bucket: null,
      motivo: null,
    });
  });

  it.each(['terminal', 'linha_ia', 'sem_visita_vencida'])(
    'a refusal with the code %s closes with the generic error',
    reason => {
      expect(flowOutcome('encerrar', { status: 'error', reason, message: reason })).toEqual({
        close: true,
        toast: 'ATTENDANCE.ERROR',
        inlineError: null,
      });
    },
  );
});

describe('new interface', () => {
  const open = (flow: AttendanceFlow, extra: object = {}): FlowSession =>
    flowSessionReducer(INITIAL_FLOW_SESSION, {
      type: 'open',
      flow,
      ctx: { conversationId: 7 },
      canDirect: true,
      nova: true,
      ...extra,
    });
  const answer = (session: FlowSession, extra: object): FlowSession =>
    flowSessionReducer(session, {
      type: 'status',
      status: { estado: 'aguardando_acao', ...extra } as AttendanceStatus,
    });
  const active = { minimo: 5, nova: true };
  const inline = (inlineError: string) => ({ close: false, toast: null, inlineError });

  describe('status read when a motivo modal opens', () => {
    it('brings the minimum of the feedback, with its question', () => {
      expect(answer(open('adiar'), { feedback_minimo: 20 }).active).toMatchObject({
        minimo: 20,
        posVisita: true,
        regra: {},
      });
      for (const feedback_minimo of [undefined, 0, '20']) {
        expect(answer(open('adiar'), { feedback_minimo }).active).toMatchObject({
          minimo: 5,
          posVisita: false,
        });
      }
    });

    it('a minimum learned from a refusal wins over a late status', () => {
      const refused = flowSessionReducer(open('adiar'), {
        type: 'finish',
        outcome: { ...inline('curto'), minimo: 25, posVisita: true },
      });
      expect(answer(refused, { feedback_minimo: 20 }).active).toMatchObject({ minimo: 25 });
    });

    it('tells the number of a request the supervision must approve', () => {
      expect(answer(open('adiar'), { pedido_a_aprovar: 2 }).active?.regra).toEqual({ pedido: 2 });
      expect(answer(open('adiar'), {}).active?.regra).toEqual({});
    });

    it('brings the refusal of an expired request, and never erases one', () => {
      const refused = answer(open('adiar'), { pedido_vencido: 'Fale com o cliente.' });
      expect(refused.active?.recusa).toBe('Fale com o cliente.');
      expect(answer(refused, {}).active?.recusa).toBe('Fale com o cliente.');
    });

    it('promises nothing when the answer is not a status', () => {
      const session = open('adiar');
      for (const status of ['<html>', null, undefined, {}]) {
        expect(
          flowSessionReducer(session, { type: 'status', status: status as AttendanceStatus }),
        ).toBe(session);
      }
    });

    it('suggests the empreendimento only to aguardar, and only one of the list', () => {
      const suggested = (flow: AttendanceFlow, empreendimento_em_lancamento?: string) =>
        answer(open(flow), { empreendimento_em_lancamento }).active?.sugestao;
      expect(suggested('aguardar', 'Alameda')).toBe('Alameda');
      expect(suggested('aguardar', 'Outro')).toBeUndefined();
      expect(suggested('aguardar')).toBeUndefined();
      expect(suggested('adiar', 'Alameda')).toBeUndefined();
      expect(answer(open('aguardar'), { pedido_vencido: 'x' }).active?.recusa).toBeUndefined();
    });

    it('is ignored with no modal open or on another flow', () => {
      const other = open('ia');
      expect(answer(other, { feedback_minimo: 20 })).toBe(other);
      expect(answer(INITIAL_FLOW_SESSION, {})).toBe(INITIAL_FLOW_SESSION);
    });
  });

  it('switch keeps telling the same caller that it is sending', () => {
    const onSending = jest.fn();
    const session = open('adiar', { ctx: { conversationId: 7, onSending } });
    expect(flowSessionReducer(session, { type: 'switch', flow: 'agendar' }).active?.ctx).toEqual({
      conversationId: 7,
      onSending,
    });
  });

  it('switch forgets what the status said, keeping the interface and onDone', () => {
    const onDone = jest.fn();
    const session = answer(
      open('adiar', { ctx: { conversationId: 7, replayClick: { item, messageId: 1 }, onDone } }),
      { feedback_minimo: 20, pedido_vencido: 'x' },
    );
    expect(flowSessionReducer(session, { type: 'switch', flow: 'agendar' }).active).toEqual({
      flow: 'agendar',
      ctx: { conversationId: 7, onDone },
      requestMode: false,
      minimo: 5,
      posVisita: false,
      nova: true,
    });
  });

  it.each<[AttendanceFlow, boolean, boolean]>([
    ['discard', true, false],
    ['discard', false, true],
    ['discard_request_legacy', true, true],
    ['ia', false, false],
  ])('%s, allowed to discard: %s, only asks for the discard: %s', (flow, canDirect, pedido) => {
    expect(soPediuDescarte(open(flow, { canDirect }).active!)).toBe(pedido);
  });

  describe('what was sent', () => {
    const result = (flow: AttendanceFlow, answered: object, input = {}) =>
      submitFlow(makeDeps({ runAction: jest.fn().mockResolvedValue(answered) }), open(flow), input);

    it('a kept lead has no notice of its own: the list tells', async () => {
      const input = { adiarMotivo: 'lead viajando' };
      expect(await result('adiar', { pedidoEnviado: false }, input)).toEqual({
        status: 'success',
        messageKey: null,
      });
      expect(flowOutcome('adiar', { status: 'success', messageKey: null }, active)).toEqual({
        close: true,
        toast: null,
        inlineError: null,
      });
      expect(await result('adiar', { pedidoEnviado: true }, input)).toEqual({
        status: 'success',
        messageKey: 'ARQOS_LEADS.AVISO.PEDIDO_ENVIADO',
      });
    });

    it.each([
      ['janela_fechada', 'SUCCESS_JANELA_FECHADA'],
      ['falhou', 'SUCCESS_CONFIRMACAO_FALHOU'],
      ['texto', 'SUCCESS'],
      ['toString', 'SUCCESS'],
      [undefined, 'SUCCESS'],
    ])('a visit whose confirmation is %s → %s', async (confirmacao, key) => {
      const answered = { pedidoEnviado: false, confirmacao };
      expect(await result('agendar', answered, { visita })).toEqual({
        status: 'success',
        messageKey: `ATTENDANCE.AGENDAR_MODAL.${key}`,
      });
      const before = makeDeps({ runAction: jest.fn().mockResolvedValue(answered) });
      expect(await submitFlow(before, openSession('agendar'), { visita })).toEqual({
        status: 'success',
        messageKey: 'ATTENDANCE.AGENDAR_MODAL.SUCCESS',
      });
    });

    it('aguardar needs the empreendimento when it is asked for, and sends it', async () => {
      const deps = makeDeps();
      const motivo = { aguardarMotivo: 'viu o decorado' };
      expect(
        await submitFlow(deps, open('aguardar'), { ...motivo, aguardarEmpreendimento: '' }),
      ).toEqual({ status: 'invalid' });
      expect(deps.runAction).not.toHaveBeenCalled();
      await submitFlow(deps, open('aguardar'), { ...motivo, aguardarEmpreendimento: 'BLVD Alti' });
      expect(deps.runAction).toHaveBeenCalledWith(7, {
        action_type: 'aguardar_lancamento',
        bucket: null,
        motivo: 'viu o decorado',
        empreendimento: 'BLVD Alti',
      });
    });
  });

  describe('refusals', () => {
    const sentence = { status: 'error', message: 'Responda antes.', recusado: true } as const;

    it.each(['adiar', 'aguardar'] as const)('a sentence stays in the %s modal', flow => {
      for (const code of ['RESPONDA_ANTES', 'PENDENTE_SUPERVISAO', 'prazo_vencido', undefined]) {
        expect(flowOutcome(flow, { ...sentence, code }, active)).toEqual({
          close: false,
          toast: null,
          inlineError: null,
          recusa: 'Responda antes.',
        });
      }
    });

    it('a short motivo and a conflict are treated as before', () => {
      expect(
        flowOutcome('adiar', { ...sentence, code: 'MOTIVO_REQUIRED', minimo: 20 }, active),
      ).toMatchObject(inline('ATTENDANCE.ADIAR_MODAL.MOTIVO_REQUIRED 20'));
      expect(
        flowOutcome('adiar', { status: 'error', message: 'Cancelado.', conflict: true }, active),
      ).toEqual({ close: true, toast: 'Cancelado.', inlineError: null });
    });

    it('a refused empreendimento says so, and the other codes are generic', () => {
      const refused = (reason: string) =>
        flowOutcome('aguardar', { status: 'error', reason, message: reason }, active);
      expect(refused('empreendimento')).toEqual({
        ...inline('ATTENDANCE.AGUARDAR_MODAL.EMPREENDIMENTO_RECUSADO'),
        errorOn: 'empreendimento',
      });
      expect(refused('nao_aplicavel')).toEqual(inline('ATTENDANCE.ERROR'));
    });

    it('a known code keeps its own text even with a sentence', () => {
      const text = (flow: AttendanceFlow, reason: string) => {
        const outcome = flowOutcome(flow, { ...sentence, reason }, active);
        return outcome.recusa ?? outcome.inlineError;
      };
      expect(text('aguardar', 'empreendimento')).toBe(
        'ATTENDANCE.AGUARDAR_MODAL.EMPREENDIMENTO_RECUSADO',
      );
      expect(text('agendar', 'data_passada')).toBe('ATTENDANCE.AGENDAR_MODAL.ERRORS.DATA_PASSADA');
      for (const flow of ['adiar', 'aguardar', 'agendar'] as const) {
        expect(text(flow, 'prazo_vencido')).toBe('Responda antes.');
      }
    });

    it('the error of the empreendimento goes only when it changes', () => {
      const refused = flowSessionReducer(flowSessionReducer(open('aguardar'), { type: 'submit' }), {
        type: 'finish',
        outcome: { ...inline('recusado'), errorOn: 'empreendimento' },
      });
      expect(flowSessionReducer(refused, { type: 'clearError' })).toBe(refused);
      const changed = flowSessionReducer(refused, {
        type: 'clearError',
        changed: 'empreendimento',
      });
      expect(changed.error).toBeNull();
      const other = flowSessionReducer(flowSessionReducer(changed, { type: 'submit' }), {
        type: 'finish',
        outcome: inline('outro'),
      });
      expect(flowSessionReducer(other, { type: 'clearError' }).error).toBeNull();
    });

    it('a visit only the supervision can schedule says so; not in the old interface', () => {
      const reason = 'corretor_so_supervisao';
      const refused = { status: 'error', reason, message: reason } as const;
      expect(flowOutcome('agendar', refused, active)).toEqual(
        inline('ATTENDANCE.AGENDAR_MODAL.ERRORS.CORRETOR_SO_SUPERVISAO'),
      );
      expect(flowOutcome('agendar', refused)).toEqual(inline('ATTENDANCE.ERROR'));
    });

    it('a bare code never reaches the screen, in any flow', () => {
      const code = { status: 'error', reason: 'codigo_novo', message: 'codigo_novo' } as const;
      const flows = ['adiar', 'aguardar', 'agendar', 'retomar', 'ia', 'discard', 'enviar_msg'];
      for (const flow of flows as AttendanceFlow[]) {
        const { toast, inlineError } = flowOutcome(flow, code, active);
        expect(toast ?? inlineError).toBe('ATTENDANCE.ERROR');
      }
    });

    it('the refusal is kept until the next submit', () => {
      const refused = flowSessionReducer(flowSessionReducer(open('aguardar'), { type: 'submit' }), {
        type: 'finish',
        outcome: flowOutcome('aguardar', sentence, active),
      });
      expect(refused).toMatchObject({ submitting: false, active: { recusa: 'Responda antes.' } });
      expect(flowSessionReducer(refused, { type: 'clearError' }).active?.recusa).toBe(
        'Responda antes.',
      );
      expect(flowSessionReducer(refused, { type: 'submit' }).active?.recusa).toBeUndefined();
    });
  });

  it.each([
    [undefined, true, 'ADIADO'],
    [{ parado_em: 'adiados', pedido_pendente: null }, true, 'ADIADO'],
    [{ parado_em: null, pedido_pendente: 'adiamento' }, true, 'PEDIDO_ENVIADO'],
    [{ parado_em: null, pedido_pendente: 'descarte' }, false, 'ADIADO'],
    [{ parado_em: null, pedido_pendente: null }, false, 'ADIADO'],
  ])('a kept lead listed as %j: shown %s, notice %s', (lead, shown, notice) => {
    expect(manterNaLista(lead as Lead | undefined)).toBe(shown);
    expect(avisoDoManter(lead as Lead | undefined)).toBe(`ARQOS_LEADS.AVISO.${notice}`);
  });
});
