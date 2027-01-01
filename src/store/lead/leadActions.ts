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

/** Rejection of a request whose user or account is no longer the current one. */
export const STALE = 'stale';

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
  async (_, { dispatch, getState, rejectWithValue }) => {
    const key = interfaceKey(getState());
    const isStale = () => interfaceKey(getState()) !== key;
    try {
      const payload = await requestLeads();
      return isStale() ? rejectWithValue(STALE) : payload;
    } catch (error) {
      if (key !== null && isPermissionDenied(error)) dispatch(accessDenied({ key }));
      if (isStale()) return rejectWithValue(STALE);
      throw error;
    }
  },
  {
    getPendingMeta: (_, { getState }) => ({ accountId: getState().auth.user?.account_id ?? null }),
  },
);
