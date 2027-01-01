import { apiService } from '@/services/APIService';
import type { ArqosInterfaceAcessoResponse } from './arqosInterfaceTypes';

export class ArqosInterfaceService {
  /** Runs in the background: a failure shows nothing (an expired session still logs out). */
  static async acesso(): Promise<ArqosInterfaceAcessoResponse> {
    const response = await apiService.get<ArqosInterfaceAcessoResponse>('arqos/meus_leads/acesso', {
      skipGlobalErrorHandler: true,
    });
    return response.data;
  }
}
