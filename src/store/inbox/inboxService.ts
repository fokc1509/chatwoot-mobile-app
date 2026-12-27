import type { AxiosRequestConfig } from 'axios';

import { apiService } from '@/services/APIService';
import type { InboxResponse } from './inboxTypes';
import { transformInbox } from '@/utils/camelCaseKeys';

export class InboxService {
  static async index(config?: AxiosRequestConfig): Promise<InboxResponse> {
    const response = await (config
      ? apiService.get<InboxResponse>('inboxes', config)
      : apiService.get<InboxResponse>('inboxes'));
    const inboxes = response.data.payload.map(transformInbox);
    return {
      payload: inboxes,
    };
  }
}
