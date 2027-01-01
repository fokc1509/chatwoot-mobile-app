import { apiService } from '@/services/APIService';
import { AttendanceService, getAttendanceErrorMessage } from '../attendanceService';

jest.mock('@/i18n', () => ({
  t: (key: string, params?: { minimo: number }) => (params ? `${key} ${params.minimo}` : key),
}));

jest.mock('@/services/APIService', () => ({
  apiService: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

describe('AttendanceService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('click() posts the body to interactive_messages opting out of the global handler', async () => {
    (apiService.post as jest.Mock).mockResolvedValueOnce({ data: { id: 1 } });
    const body = { selected_option_label: 'Sim', selected_option_value: 'sim', in_reply_to: 55 };

    await expect(AttendanceService.click(42, body)).resolves.toBeUndefined();

    expect(apiService.post).toHaveBeenCalledWith('conversations/42/interactive_messages', body, {
      skipGlobalErrorHandler: true,
    });
  });

  it('action() posts the body to attendance_action', async () => {
    (apiService.post as jest.Mock).mockResolvedValueOnce({ data: '' });
    const body = { action_type: 'switch_to_ia' as const, bucket: null, motivo: null };

    await expect(AttendanceService.action(42, body)).resolves.toEqual({ pedidoEnviado: false });

    expect(apiService.post).toHaveBeenCalledWith('conversations/42/attendance_action', body, {
      skipGlobalErrorHandler: true,
    });
  });

  it('action() tells a request sent to the supervision from any other body', async () => {
    const body = { action_type: 'vigia_adiar' as const, bucket: null, motivo: 'lead viajando' };
    const pedidoEnviado = async (data: unknown) => {
      (apiService.post as jest.Mock).mockResolvedValueOnce({ data });
      return (await AttendanceService.action(42, body)).pedidoEnviado;
    };

    expect(await pedidoEnviado({ pedido_enviado: true })).toBe(true);
    for (const data of ['', null, undefined, {}, { ok: true }, { pedido_enviado: 'true' }]) {
      expect(await pedidoEnviado(data)).toBe(false);
    }
  });

  it('action() tells what happened to the confirmation of a visit, only when the server says it', async () => {
    const body = { action_type: 'agendar_visita' as const, bucket: null, motivo: null };
    const result = async (data: unknown) => {
      (apiService.post as jest.Mock).mockResolvedValueOnce({ data });
      return AttendanceService.action(42, body);
    };

    expect(await result({ ok: true, versao: 2, confirmacao: 'janela_fechada' })).toEqual({
      pedidoEnviado: false,
      confirmacao: 'janela_fechada',
    });
    for (const data of ['', null, {}, { confirmacao: null }, { confirmacao: 3 }]) {
      expect(await result(data)).toStrictEqual({ pedidoEnviado: false });
    }
  });

  it('status() gets attendance_action/status and returns the raw snake_case payload', async () => {
    const data = {
      estado: 'aprovacao_pendente',
      tipo: 'descarte',
      pode_aprovar: true,
      message_id: 99,
      opcoes: [{ label: 'Aprovar', value: 'aprovar' }],
      contexto: { motivo: 'Não responde', bucket: 'descartado' },
    };
    (apiService.get as jest.Mock).mockResolvedValueOnce({ data });

    const response = await AttendanceService.status(42);

    expect(apiService.get).toHaveBeenCalledWith('conversations/42/attendance_action/status', {
      skipGlobalErrorHandler: true,
    });
    expect(response).toEqual(data);
  });
});

describe('getAttendanceErrorMessage', () => {
  it('maps MOTIVO_REQUIRED to the adiar modal text with the minimum of the server', () => {
    const message = (minimo?: unknown) =>
      getAttendanceErrorMessage({
        response: {
          status: 422,
          data: { error: 'motivo obrigatorio', code: 'MOTIVO_REQUIRED', minimo },
        },
      });
    expect(message(20)).toBe('ATTENDANCE.ADIAR_MODAL.MOTIVO_REQUIRED 20');
    for (const invalid of [undefined, null, 0, -3, 7.5, '20']) {
      expect(message(invalid)).toBe('ATTENDANCE.ADIAR_MODAL.MOTIVO_REQUIRED 5');
    }
  });

  it('returns the server error for a 403', () => {
    const error = {
      response: {
        status: 403,
        data: { error: 'Você não tem permissão para responder este botão.' },
      },
    };
    expect(getAttendanceErrorMessage(error)).toBe(
      'Você não tem permissão para responder este botão.',
    );
  });

  it('returns the server error for a 422', () => {
    const error = {
      response: { status: 422, data: { error: 'bucket e motivo sao obrigatorios' } },
    };
    expect(getAttendanceErrorMessage(error)).toBe('bucket e motivo sao obrigatorios');
  });

  it('falls back to the server message field', () => {
    const error = { response: { status: 422, data: { message: 'Algo deu errado' } } };
    expect(getAttendanceErrorMessage(error)).toBe('Algo deu errado');
  });

  it('in the new interface, prefers the sentence to the code that comes with it', () => {
    const data = { error: 'prazo_vencido', message: 'O prazo já passou.' };
    for (const status of [403, 409, 422]) {
      expect(getAttendanceErrorMessage({ response: { status, data } }, true)).toBe(data.message);
    }
    const reversed = { error: data.message, message: data.error };
    expect(getAttendanceErrorMessage({ response: { status: 422, data: reversed } }, true)).toBe(
      data.message,
    );
    const known = { ...data, code: 'MOTIVO_REQUIRED', minimo: 20 };
    expect(getAttendanceErrorMessage({ response: { status: 422, data: known } }, true)).toBe(
      'ATTENDANCE.ADIAR_MODAL.MOTIVO_REQUIRED 20',
    );
    expect(getAttendanceErrorMessage({ response: { status: 422, data } })).toBe('prazo_vencido');
    expect(getAttendanceErrorMessage({ response: { status: 409, data } })).toBe('ATTENDANCE.ERROR');
  });

  it('returns the server sentence for a 409, with or without a code', () => {
    const error = 'Este pedido de descarte foi cancelado porque a visita foi agendada.';
    for (const data of [
      { error, code: 'PEDIDO_CANCELADO_VISITA' },
      { error },
      { message: error },
    ]) {
      expect(getAttendanceErrorMessage({ response: { status: 409, data } })).toBe(error);
    }
  });

  it('never shows the bare machine code of a 409', () => {
    for (const data of [{ error: 'pedido_cancelado' }, { message: 'pedido_cancelado' }, {}]) {
      expect(getAttendanceErrorMessage({ response: { status: 409, data } })).toBe(
        'ATTENDANCE.ERROR',
      );
    }
  });

  it('explains a role refusal, but not an expired session', () => {
    const refusal = { error: 'You are not authorized to do this action' };
    expect(getAttendanceErrorMessage({ response: { status: 401, data: refusal } })).toBe(
      'ERRORS.NOT_ALLOWED',
    );
    expect(getAttendanceErrorMessage({ response: { status: 401, data: {} } })).toBe(
      'ATTENDANCE.ERROR',
    );
  });

  it('returns the generic key for 5xx, network and malformed errors', () => {
    expect(getAttendanceErrorMessage({ response: { status: 500, data: { error: 'boom' } } })).toBe(
      'ATTENDANCE.ERROR',
    );
    expect(getAttendanceErrorMessage(new Error('Network Error'))).toBe('ATTENDANCE.ERROR');
    expect(getAttendanceErrorMessage({ response: { status: 403, data: {} } })).toBe(
      'ATTENDANCE.ERROR',
    );
    expect(getAttendanceErrorMessage(undefined)).toBe('ATTENDANCE.ERROR');
  });
});
