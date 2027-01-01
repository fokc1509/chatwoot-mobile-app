import { useAppSelector } from '@/hooks';
import { selectIsReconnecting } from '@/store/call/arqosReconnectSlice';
import type { LiveCall } from '@/store/call/callTypes';

import { callTimerStart } from '@/utils/voiceCallUtils';

import { callStatusText, type CallStatusFlags } from '../utils/callStatusText';
import { useCallDuration } from './useCallDuration';

export const useCallStatusText = (
  call: LiveCall,
  activeSince: number | undefined,
  flags: CallStatusFlags,
) => {
  const isReconnecting = useAppSelector(state => selectIsReconnecting(state, call.callSid));
  const duration = useCallDuration(
    flags.isConnected ? callTimerStart(call, activeSince) : undefined,
  );
  return callStatusText(call, duration, { ...flags, isReconnecting });
};
