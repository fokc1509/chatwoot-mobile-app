import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { RootState } from '@/store';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';

// By account and inbox: right after an account switch, the inboxes of the old account may be asked
// about in the new one, which does not know them. An inbox that was not asked about, or whose
// request failed, is absent.
const initialState: Record<string, boolean> = {};
const keyOf = (accountId: number, inboxId: number) => `${accountId}:${inboxId}`;

/** Which ZuckZap (`wzz`) inboxes have the server's converter, without which the app cannot call. */
const arqosConverterSlice = createSlice({
  name: 'arqosConverters',
  initialState,
  reducers: {
    converterKnown: (
      state,
      { payload }: PayloadAction<{ accountId: number; inboxId: number; enabled: boolean }>,
    ) => {
      state[keyOf(payload.accountId, payload.inboxId)] = payload.enabled;
    },
  },
  extraReducers: builder => {
    builder.addCase('auth/logout', () => initialState);
  },
});

export const { converterKnown } = arqosConverterSlice.actions;

/** Undefined while unknown. Without an account, asks about the selected one. */
export const selectHasConverter = (
  state: RootState,
  inboxId?: number,
  accountId?: number,
): boolean | undefined => {
  const account = accountId ?? selectCurrentUserAccountId(state);
  if (inboxId == null || !account) return undefined;
  return state.arqosConverters?.[keyOf(account, inboxId)];
};

export default arqosConverterSlice.reducer;
