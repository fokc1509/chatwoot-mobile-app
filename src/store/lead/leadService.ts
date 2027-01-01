import { apiService } from '@/services/APIService';
import type { Lead, Vendido } from './leadTypes';

/** Answer of `GET arqos/meus_leads`. */
export interface MeusLeadsResponse {
  leads: Lead[];
  /** Sales of the last 30 days, outside the groups. An older server does not send them. */
  vendidos?: Vendido[];
  meta: { total: number; gerado_em: string };
}

// Without a limit, a request lost with the connection would hold every later reload.
const TIMEOUT_MS = 20_000;

export class LeadService {
  /** Runs in the background: the screen shows the failure, not a toast. */
  static async list(): Promise<MeusLeadsResponse> {
    const response = await apiService.get<MeusLeadsResponse>('arqos/meus_leads', {
      skipGlobalErrorHandler: true,
      timeout: TIMEOUT_MS,
    });
    return response.data;
  }
}
