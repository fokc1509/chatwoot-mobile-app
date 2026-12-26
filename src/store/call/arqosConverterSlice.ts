import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { RootState } from '@/store';

// By inbox id; an inbox that was not asked about, or whose request failed, is absent.
const initialState: Record<number, boolean> = {};

/** Which ZuckZap (`wzz`) inboxes have the server's converter, without which the app cannot call. */
const arqosConverterSlice = createSlice({
  name: 'arqosConverters',
  initialState,
  reducers: {
    converterKnown: (state, action: PayloadAction<{ inboxId: number; enabled: boolean }>) => {
      state[action.payload.inboxId] = action.payload.enabled;
    },
  },
  extraReducers: builder => {
    builder.addCase('auth/logout', () => initialState);
  },
});

export const { converterKnown } = arqosConverterSlice.actions;

/** Undefined while unknown. */
export const selectHasConverter = (state: RootState, inboxId?: number): boolean | undefined =>
  inboxId == null ? undefined : state.arqosConverters?.[inboxId];

export default arqosConverterSlice.reducer;
