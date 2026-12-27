import { useCallback, useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { useAppSelector } from '@/hooks';
import {
  canUseFullScreenIntent,
  openFullScreenIntentSettings,
} from '@/services/voice/chatwootCalls';
import { selectHasArqosCallingInbox } from '@/store/call/arqosCallSelectors';

type FullScreenPromptState = {
  platform: string;
  receivesCalls: boolean;
  isAllowed: boolean;
  isDismissed: boolean;
};

export const shouldShowFullScreenPrompt = ({
  platform,
  receivesCalls,
  isAllowed,
  isDismissed,
}: FullScreenPromptState) => platform === 'android' && receivesCalls && !isAllowed && !isDismissed;

/**
 * Tells whether to ask for Android's full-screen notifications, without which a locked phone
 * rings with the screen off. The dismissal is kept in memory only, so the next start asks again.
 */
export const useFullScreenCallPrompt = () => {
  const receivesCalls = useAppSelector(selectHasArqosCallingInbox);
  const [isAllowed, setIsAllowed] = useState(true);
  const [isDismissed, setIsDismissed] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'android' || !receivesCalls) return undefined;
    const check = () => setIsAllowed(canUseFullScreenIntent());
    check();
    const subscription = AppState.addEventListener('change', status => {
      if (status === 'active') check();
    });
    return () => subscription.remove();
  }, [receivesCalls]);

  const dismiss = useCallback(() => setIsDismissed(true), []);

  return {
    isVisible: shouldShowFullScreenPrompt({
      platform: Platform.OS,
      receivesCalls,
      isAllowed,
      isDismissed,
    }),
    openSettings: openFullScreenIntentSettings,
    dismiss,
  };
};
