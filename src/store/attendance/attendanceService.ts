import type { AxiosRequestConfig } from 'axios';

import { apiService } from '@/services/APIService';
import I18n from '@/i18n';
import { getHttpStatus } from '@/utils/httpUtils';
import { classifyUnauthorized } from '@/utils/unauthorized';
import { ADIAR_MOTIVO_MIN, isMachineCode, parseMotivoMin } from './attendanceRules';
import type {
  AttendanceActionBody,
  AttendanceActionResult,
  AttendanceStatus,
  InteractiveClickBody,
} from './attendanceTypes';

// 403/409/422 carry user-facing rule errors; the global handler must not toast them.
const OPT_OUT: AxiosRequestConfig = { skipGlobalErrorHandler: true };

export class AttendanceService {
  static async click(conversationId: number, body: InteractiveClickBody): Promise<void> {
    await apiService.post(`conversations/${conversationId}/interactive_messages`, body, {
      ...OPT_OUT,
    });
  }

  static async action(
    conversationId: number,
    body: AttendanceActionBody,
  ): Promise<AttendanceActionResult> {
    // The body is usually an empty string, whose `pedido_enviado` is undefined too.
    const { data } = await apiService.post<{
      pedido_enviado?: unknown;
      confirmacao?: unknown;
    } | null>(`conversations/${conversationId}/attendance_action`, body, { ...OPT_OUT });
    const result: AttendanceActionResult = { pedidoEnviado: data?.pedido_enviado === true };
    if (typeof data?.confirmacao === 'string') result.confirmacao = data.confirmacao;
    return result;
  }

  /** Raw snake_case payload — intentionally not camelCased. */
  static async status(conversationId: number): Promise<AttendanceStatus> {
    const response = await apiService.get<AttendanceStatus>(
      `conversations/${conversationId}/attendance_action/status`,
      { ...OPT_OUT },
    );
    return response.data;
  }
}

type ErrorData = { error?: unknown; message?: unknown; code?: unknown; minimo?: unknown };

const getErrorData = (error: unknown): ErrorData | undefined => {
  if (typeof error !== 'object' || error === null) return undefined;
  const data = (error as { response?: { data?: unknown } }).response?.data;
  return typeof data === 'object' && data !== null ? (data as ErrorData) : undefined;
};

const nonEmpty = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

// MOTIVO_REQUIRED → the adiar modal text; 401 role refusal → ERRORS.NOT_ALLOWED; other 403/409/422 → the server's
// `error` (or `message`), except a bare code in a 409; anything else → the generic attendance error.
// In the new interface a sentence in either field wins over a code in the other.
export const getAttendanceErrorMessage = (error: unknown, novaInterface = false): string => {
  const status = getHttpStatus(error);
  const data = getErrorData(error);
  if (data?.code === 'MOTIVO_REQUIRED') {
    return I18n.t('ATTENDANCE.ADIAR_MODAL.MOTIVO_REQUIRED', {
      minimo: parseMotivoMin(data.minimo) ?? ADIAR_MOTIVO_MIN,
    });
  }
  if (status === 401 && classifyUnauthorized(data) === 'forbidden') {
    return I18n.t('ERRORS.NOT_ALLOWED');
  }
  if (status === 403 || status === 409 || status === 422) {
    const texts = [data?.error, data?.message].filter(nonEmpty);
    const sentence = novaInterface ? texts.find(text => !isMachineCode(text)) : undefined;
    const text = sentence ?? texts[0];
    if (text && !(status === 409 && isMachineCode(text))) return text;
  }
  return I18n.t('ATTENDANCE.ERROR');
};
