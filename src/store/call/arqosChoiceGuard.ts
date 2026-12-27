import { AppState } from 'react-native';

import type { RootState } from '@/store';
import { selectCurrentUserAccountId, selectUserId } from '@/store/auth/authSelectors';

import {
  selectHasActiveCall,
  selectHasIncomingCall,
  selectIsJoining,
  selectPlacingCall,
} from './callSelectors';

export type ChoiceSession = { userId?: number; accountId?: number };

/**
 * Whether the user of this session may still be asked about a call, or have it placed: the app is in
 * front and there is no other call.
 */
export const canChoose = (state: RootState, { userId, accountId }: ChoiceSession): boolean =>
  // iOS is only `inactive` under the notification center, still in front.
  AppState.currentState !== 'background' &&
  !!userId &&
  selectUserId(state) === userId &&
  Number(selectCurrentUserAccountId(state)) === Number(accountId) &&
  !selectHasIncomingCall(state) &&
  !selectHasActiveCall(state) &&
  !selectPlacingCall(state) &&
  !selectIsJoining(state);
