import { createSlice, isAnyOf } from '@reduxjs/toolkit';

import { authActions } from '@/store/auth/authActions';
import { setAccount } from '@/store/auth/authSlice';
import { fetchLeads, STALE } from './leadActions';
import type { Lead, Vendido } from './leadTypes';

export interface LeadsState {
  accountId: number | null;
  leads: Lead[];
  vendidos: Vendido[];
  /** Server time of the list; null until the first one arrives. */
  geradoEm: string | null;
  status: 'ocioso' | 'carregando' | 'pronto' | 'erro';
}

const initialState: LeadsState = {
  accountId: null,
  leads: [],
  vendidos: [],
  geradoEm: null,
  status: 'ocioso',
};

const forAccount = (state: LeadsState, accountId: number | null): LeadsState =>
  state.accountId === accountId ? state : { ...initialState, accountId };

// Logout empties it too: see the root reducer.
const leadSlice = createSlice({
  name: 'leads',
  initialState,
  reducers: {},
  extraReducers: builder => {
    builder
      .addCase(setAccount, (state, action) => forAccount(state, action.payload))
      .addCase(fetchLeads.pending, (state, action) => {
        const next = forAccount(state, action.meta.accountId);
        // Only until the first list: a background reload does not hide what is on screen.
        if (next.geradoEm === null) next.status = 'carregando';
        return next;
      })
      .addCase(fetchLeads.fulfilled, (state, action) => {
        Object.assign(state, action.payload, { status: 'pronto' });
      })
      .addCase(fetchLeads.rejected, (state, action) => {
        if (action.payload !== STALE) state.status = 'erro';
      })
      // An SSO link puts another user in, maybe in the same account, without a logout.
      .addMatcher(
        isAnyOf(
          authActions.login.fulfilled,
          authActions.verifyMfa.fulfilled,
          authActions.loginWithSso.fulfilled,
        ),
        () => initialState,
      );
  },
});

export default leadSlice.reducer;
