import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import { arqosInterfaceActions } from './arqosInterfaceActions';
import type { ArqosInterfaceState } from './arqosInterfaceTypes';

const initialState: ArqosInterfaceState = { access: {}, preference: {} };

const arqosInterfaceSlice = createSlice({
  name: 'arqosInterface',
  initialState,
  reducers: {
    setPreference: (state, action: PayloadAction<{ key: string; on: boolean }>) => {
      state.preference[action.payload.key] = action.payload.on;
    },
    /** A request of the new interface was refused. The preference stays for when access returns. */
    accessDenied: (state, action: PayloadAction<{ key: string }>) => {
      state.access[action.payload.key] = false;
    },
  },
  extraReducers: builder => {
    builder.addCase(arqosInterfaceActions.checkAccess.fulfilled, (state, action) => {
      state.access[action.payload.key] = action.payload.podeUsar;
    });
  },
});

export const { setPreference, accessDenied } = arqosInterfaceSlice.actions;
export default arqosInterfaceSlice.reducer;
