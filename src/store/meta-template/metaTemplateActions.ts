import { createAsyncThunk } from '@reduxjs/toolkit';

import { getHttpStatus, isCanceledError } from '@/utils/httpUtils';
import { isExpiredSession } from '@/utils/unauthorized';
import { filterVisibleTemplates, normalizeTemplateRow } from './metaTemplateNormalize';
import { getTemplateErrorMessage, MetaTemplateService } from './metaTemplateService';
import type { MetaInboxConfig, MetaTemplate } from './metaTemplateTypes';

// Minimal view of the root state. Using RootState here would make the store
// type depend on itself (the slice imports these thunks).
interface MetaTemplateThunkState {
  inboxes: { entities: Record<number, { metaInboxConfig?: MetaInboxConfig } | undefined> };
}

export interface MetaTemplateListPayload {
  inboxId: number;
  templates: MetaTemplate[];
}

export interface MetaTemplateListError {
  inboxId: number;
  /** Undefined without a response, and for an expired session: neither says anything on access. */
  status: number | undefined;
}

const inboxConfig = (getState: () => unknown, inboxId: number) =>
  (getState() as MetaTemplateThunkState).inboxes.entities[inboxId]?.metaInboxConfig;

const fetchTemplates = createAsyncThunk<
  MetaTemplateListPayload,
  number,
  { rejectValue: MetaTemplateListError }
>('metaTemplates/fetchTemplates', async (inboxId, { getState, rejectWithValue }) => {
  try {
    const rows = await MetaTemplateService.list(inboxId);
    const templates = filterVisibleTemplates(
      rows.map(normalizeTemplateRow),
      inboxConfig(getState, inboxId),
    );
    return { inboxId, templates };
  } catch (error) {
    if (isCanceledError(error)) throw error;
    return rejectWithValue({
      inboxId,
      status: isExpiredSession(error) ? undefined : getHttpStatus(error),
    });
  }
});

export const metaTemplateActions = {
  /** 2xx → access=true + visible list; 401/403/404 → access=false (button hidden). */
  fetchTemplates,

  /** Pulls templates from Meta, then refetches the list (also after a failure). */
  syncTemplates: createAsyncThunk<void, number, { rejectValue: string }>(
    'metaTemplates/syncTemplates',
    async (inboxId, { dispatch, rejectWithValue }) => {
      let canceled = false;
      try {
        await MetaTemplateService.sync(inboxId);
      } catch (error) {
        canceled = isCanceledError(error);
        if (canceled) throw error;
        return rejectWithValue(getTemplateErrorMessage(error));
      } finally {
        // After an account switch the inbox is not in the active account: the refetch
        // would be denied and hide its template button.
        if (!canceled) await dispatch(fetchTemplates(inboxId));
      }
    },
  ),

  /** A missing endpoint or any error means "free text only"; only a cancellation rejects. */
  fetchEmpreendimentos: createAsyncThunk<string[]>(
    'metaTemplates/fetchEmpreendimentos',
    async () => {
      try {
        return await MetaTemplateService.empreendimentos();
      } catch (error) {
        if (isCanceledError(error)) throw error;
        return [];
      }
    },
  ),
};
