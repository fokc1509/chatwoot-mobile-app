import { CommonActions, useNavigation, useRoute } from '@react-navigation/native';
import { useCallback, useEffect, useRef } from 'react';

import { showToast } from '@/utils/toastUtils';

type Rota = { key: string; name: string };

/**
 * Leaves the lead screen once, whoever asks first: an action that closes it (`onDone`), the list that
 * no longer has the lead, or the back button. What comes later neither warns nor goes back again.
 */
export const useSairDoLead = () => {
  const navigation = useNavigation();
  const { key } = useRoute();
  const saindo = useRef(false);

  /** Takes this screen out with those opened from it. False when another conversation is on top. */
  const tirar = useCallback((): boolean => {
    const state = navigation.getState()!;
    const rotas = state.routes as Rota[];
    const esta = rotas.findIndex(rota => rota.key === key);
    const outra = rotas.findIndex((rota, i) => i > esta && rota.name === 'ChatScreen');
    const ficam = [...rotas.slice(0, esta), ...(outra < 0 ? [] : rotas.slice(outra))];
    // Opened by a push, there is nothing below.
    const routes = ficam.length ? ficam : [{ name: 'Tab' }];
    navigation.dispatch(
      CommonActions.reset({ ...state, routes, index: routes.length - 1 } as typeof state),
    );
    return outra < 0;
  }, [navigation, key]);

  // The screen that sends a template holds the exit until the answer, and then returns here.
  useEffect(
    () =>
      navigation.addListener('focus', () => {
        if (saindo.current) tirar();
      }),
    [navigation, tirar],
  );

  return useCallback(
    (aviso?: string) => {
      if (saindo.current) return;
      saindo.current = true;
      // Over another conversation the notice would seem to speak of that one.
      if (tirar() && aviso) showToast({ message: aviso });
    },
    [tirar],
  );
};
