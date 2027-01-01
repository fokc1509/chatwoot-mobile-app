import { createAsyncThunk } from '@reduxjs/toolkit';

import {
  interfaceKey,
  type InterfaceKeyState,
} from '@/store/arqos-interface/arqosInterfaceSelectors';
import { accessDenied } from '@/store/arqos-interface/arqosInterfaceSlice';
import { isPermissionDenied } from '@/utils/unauthorized';
import { LeadService } from './leadService';
import type { Lead, Vendido } from './leadTypes';

export interface LeadsPayload {
  leads: Lead[];
  vendidos: Vendido[];
  geradoEm: string;
}

/**
 * Rejection of a request followed by a newer one, or whose user or account is no longer the
 * current one.
 */
export const STALE = 'stale';

// A later request can start while this one runs: the account was left and chosen again, or the new
// interface was turned off and on.
let latestRequestId: string | undefined;

const requestLeads = async (): Promise<LeadsPayload> => {
  const response = await LeadService.list();
  // A 200 that is not the server's answer, such as a page of a proxy.
  if (!Array.isArray(response?.leads) || !response.meta?.gerado_em) {
    throw new Error('Unexpected leads answer');
  }
  return {
    leads: response.leads,
    vendidos: response.vendidos ?? [],
    geradoEm: response.meta.gerado_em,
  };
};

/** Brings the broker's list. A refusal also takes the access to the new interface away. */
export const fetchLeads = createAsyncThunk<
  LeadsPayload,
  void,
  { state: InterfaceKeyState; rejectValue: typeof STALE; pendingMeta: { accountId: number | null } }
>(
  'leads/fetchLeads',
  async (_, { dispatch, getState, rejectWithValue, requestId }) => {
    latestRequestId = requestId;
    const key = interfaceKey(getState());
    const isLatest = () => latestRequestId === requestId;
    const isStale = () => !isLatest() || interfaceKey(getState()) !== key;
    try {
      const payload = await requestLeads();
      return isStale() ? rejectWithValue(STALE) : payload;
    } catch (error) {
      if (key !== null && isLatest() && isPermissionDenied(error)) dispatch(accessDenied({ key }));
      if (isStale()) return rejectWithValue(STALE);
      throw error;
    }
  },
  {
    getPendingMeta: (_, { getState }) => ({ accountId: getState().auth.user?.account_id ?? null }),
  },
);
