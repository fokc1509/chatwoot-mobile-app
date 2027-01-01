import type { AxiosRequestConfig } from 'axios';

import { apiService } from '@/services/APIService';
import { isMachineCode } from '@/store/attendance/attendanceRules';
import { getHttpStatus } from '@/utils/httpUtils';
import type { LeadLembrete, Prazo } from './leadTypes';

/** Answer of `GET conversations/:id/lembrete`. */
export interface LembreteResponse {
  /** Until when to talk to the lead; null when the server cannot tell. */
  prazo: Prazo | null;
  /** The reminder already set. */
  lembrete: Pick<LeadLembrete, 'quando' | 'nota'> | null;
}

export interface LembreteBody {
  /** ISO 8601. */
  quando: string;
  nota: string;
}

// The sheet tells every failure itself, and does not close while it sends: without a limit, a
// request lost with the connection would hold it.
const CONFIG: AxiosRequestConfig = { skipGlobalErrorHandler: true, timeout: 20_000 };

const urlOf = (displayId: number) => `conversations/${displayId}/lembrete`;

/** One reminder per lead: saving replaces the previous one. */
export class LembreteService {
  static async get(displayId: number): Promise<LembreteResponse> {
    const { data } = await apiService.get<Partial<LembreteResponse> | null>(
      urlOf(displayId),
      CONFIG,
    );
    return { prazo: data?.prazo ?? null, lembrete: data?.lembrete ?? null };
  }

  static async save(displayId: number, body: LembreteBody): Promise<void> {
    await apiService.post(urlOf(displayId), body, CONFIG);
  }

  static async remove(displayId: number): Promise<void> {
    await apiService.delete(urlOf(displayId), CONFIG);
  }
}

/** What a refusal (422) says: its code, and the sentence when there is one. Null for other errors. */
export const recusaDoLembrete = (
  error: unknown,
): { code: string | null; frase: string | null } | null => {
  if (getHttpStatus(error) !== 422) return null;
  const { data } = (error as { response: { data?: unknown } }).response;
  if (typeof data !== 'object' || data === null) return null;

  const { code, error: frase } = data as { code?: unknown; error?: unknown };
  const temFrase = typeof frase === 'string' && !!frase && !isMachineCode(frase.toLowerCase());
  return {
    code: typeof code === 'string' && code ? code : null,
    frase: temFrase ? frase : null,
  };
};
