import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { RootState } from '@/store';

/** Whether the contact lets the company call them; only known for what happened with the app open. */
export type ArqosCallPermission = 'waiting' | 'approved' | 'denied';

type Target = { accountId: number; conversationDisplayId: number };

// Conversation numbers repeat across accounts.
const keyOf = ({ accountId, conversationDisplayId }: Target) =>
  `${accountId}:${conversationDisplayId}`;

const initialState: Record<string, ArqosCallPermission> = {};

const arqosPermissionSlice = createSlice({
  name: 'arqosPermissions',
  initialState,
  reducers: {
    permissionRequested: (state, action: PayloadAction<Target>) => {
      state[keyOf(action.payload)] = 'waiting';
    },
    permissionUpdated: (
      state,
      action: PayloadAction<Target & { status: Exclude<ArqosCallPermission, 'waiting'> }>,
    ) => {
      state[keyOf(action.payload)] = action.payload.status;
    },
    permissionCleared: (state, action: PayloadAction<Target>) => {
      delete state[keyOf(action.payload)];
    },
  },
  extraReducers: builder => {
    builder.addCase('auth/logout', () => initialState);
  },
});

export const { permissionRequested, permissionUpdated, permissionCleared } =
  arqosPermissionSlice.actions;

export const selectArqosCallPermission = (
  state: RootState,
  accountId: number,
  conversationDisplayId: number,
): ArqosCallPermission | undefined =>
  state.arqosPermissions[keyOf({ accountId, conversationDisplayId })];

export default arqosPermissionSlice.reducer;
