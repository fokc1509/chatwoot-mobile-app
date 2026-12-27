import { createAsyncThunk } from '@reduxjs/toolkit';
import type { AxiosRequestConfig } from 'axios';

import { getHttpStatus } from '@/utils/httpUtils';

import { InboxService } from './inboxService';
import type { InboxResponse } from './inboxTypes';

export const inboxActions = {
  fetchInboxes: createAsyncThunk<
    InboxResponse,
    Pick<AxiosRequestConfig, 'timeout' | 'skipGlobalErrorHandler'> | void
  >('inboxes/fetchInboxes', async (config, { rejectWithValue }) => {
    try {
      const response = await InboxService.index(config ?? undefined);
      return response;
    } catch (error) {
      // Never the error itself, whose request carries the session.
      console.error(`Loading the inboxes failed (${getHttpStatus(error)})`);
      const message = error instanceof Error ? error.message : '';
      return rejectWithValue(message);
    }
  }),
};
