import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { RootState } from '@/store';

const initialState: { callSid: string | null } = { callSid: null };

/** The ZuckZap (`wzz`) call whose lost audio connection is being replaced. */
const arqosReconnectSlice = createSlice({
  name: 'arqosReconnect',
  initialState,
  reducers: {
    reconnectStarted: (state, { payload }: PayloadAction<string>) => {
      state.callSid = payload;
    },
    reconnectEnded: () => initialState,
  },
  extraReducers: builder => {
    builder.addCase('auth/logout', () => initialState);
  },
});

export const { reconnectStarted, reconnectEnded } = arqosReconnectSlice.actions;

/** False when the slice is missing, as in the partial stores of other specs. */
export const selectIsReconnecting = (state: RootState, callSid?: string): boolean =>
  !!callSid && state.arqosReconnect?.callSid === callSid;

export default arqosReconnectSlice.reducer;
