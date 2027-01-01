import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { AppState } from 'react-native';

const TICK_MS = 30_000;

/** The current time, for the texts that count it. Moves only while the screen is in sight. */
export const useRelogio = (): number => {
  const [agora, setAgora] = useState(Date.now);

  useFocusEffect(
    useCallback(() => {
      const acertar = () => {
        // Android keeps JS timers running in background.
        if (AppState.currentState !== 'background') setAgora(Date.now());
      };
      acertar();
      const interval = setInterval(acertar, TICK_MS);
      const subscription = AppState.addEventListener('change', acertar);
      return () => {
        clearInterval(interval);
        subscription.remove();
      };
    }, []),
  );

  return agora;
};
