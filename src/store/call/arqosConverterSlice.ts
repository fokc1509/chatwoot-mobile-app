import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

import type { CallLine } from '@/services/voice/arqos/arqosCallTypes';
import type { RootState } from '@/store';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';

// By account, inbox and line: right after an account switch, the inboxes of the old account may be
// asked about in the new one, which does not know them. A line that was not asked about, or whose
// request failed, is absent.
const initialState: Record<string, boolean> = {};
const keyOf = (accountId: number, inboxId: number, line?: CallLine) =>
  `${accountId}:${inboxId}${line === 'secondary' ? ':secondary' : ''}`;

/** Which ZuckZap (`wzz`) lines have the server's converter, without which the app cannot call. */
const arqosConverterSlice = createSlice({
  name: 'arqosConverters',
  initialState,
  reducers: {
    converterKnown: (
      state,
      {
        payload,
      }: PayloadAction<{ accountId: number; inboxId: number; line?: CallLine; enabled: boolean }>,
    ) => {
      state[keyOf(payload.accountId, payload.inboxId, payload.line)] = payload.enabled;
    },
  },
  extraReducers: builder => {
    builder.addCase('auth/logout', () => initialState);
  },
});

export const { converterKnown } = arqosConverterSlice.actions;

/** Undefined while unknown. Without an account, the selected one; without a line, the primary. */
export const selectHasConverter = (
  state: RootState,
  inboxId?: number,
  accountId?: number,
  line?: CallLine,
): boolean | undefined => {
  const account = accountId ?? selectCurrentUserAccountId(state);
  if (inboxId == null || !account) return undefined;
  return state.arqosConverters?.[keyOf(account, inboxId, line)];
};

export default arqosConverterSlice.reducer;
