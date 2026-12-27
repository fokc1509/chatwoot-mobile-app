import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { CallLine } from '@/services/voice/arqos/arqosCallTypes';
import type { RootState } from '@/store';

/** Whether the contact lets the company call them; only known for what happened with the app open. */
export type ArqosCallPermission = 'waiting' | 'approved' | 'denied';

// Without a line, the primary.
type Target = { accountId: number; conversationDisplayId: number; line?: CallLine };

// Conversation numbers repeat across accounts. Each line has its own number, which the contact
// allows apart from the other.
const keyOf = ({ accountId, conversationDisplayId, line }: Target) =>
  `${accountId}:${conversationDisplayId}${line === 'secondary' ? ':secondary' : ''}`;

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
  line?: CallLine,
): ArqosCallPermission | undefined =>
  state.arqosPermissions[keyOf({ accountId, conversationDisplayId, line })];

export default arqosPermissionSlice.reducer;
