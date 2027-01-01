import { CommonActions, useNavigation, useRoute } from '@react-navigation/native';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

import { showToast } from '@/utils/toastUtils';

type Rota = { key: string; name: string; params?: { conversationId?: number } };

/**
 * Leaves the lead screen once, whoever asks first: an action that closes it (`onDone`), the list that
 * no longer has the lead, or the back button. What comes later neither warns nor goes back again.
 *
 * An action in progress keeps it, and may call it when this screen is gone or its route, reused by a
 * push, shows another lead: then it does nothing.
 */
export const useSairDoLead = () => {
  const navigation = useNavigation();
  const { key, params } = useRoute() as Rota;
  const conversationId = params?.conversationId;
  const saindo = useRef(false);
  const montada = useRef(false);
  useLayoutEffect(() => {
    montada.current = true;
    return () => {
      montada.current = false;
    };
  }, []);

  /** -1 when the route is gone, or already shows another conversation. */
  const posicao = useCallback(
    () =>
      (navigation.getState()!.routes as Rota[]).findIndex(
        rota => rota.key === key && rota.params?.conversationId === conversationId,
      ),
    [navigation, key, conversationId],
  );

  /** Takes this screen out with those opened from it. False when another conversation is on top. */
  const tirar = useCallback((): boolean => {
    const state = navigation.getState()!;
    const rotas = state.routes as Rota[];
    const esta = posicao();
    const outra = rotas.findIndex((rota, i) => i > esta && rota.name === 'ChatScreen');
    const ficam = [...rotas.slice(0, esta), ...(outra < 0 ? [] : rotas.slice(outra))];
    // Opened by a push, there is nothing below.
    const routes = ficam.length ? ficam : [{ name: 'Tab' }];
    navigation.dispatch(
      CommonActions.reset({ ...state, routes, index: routes.length - 1 } as typeof state),
    );
    return outra < 0;
  }, [navigation, posicao]);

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
      if (saindo.current || !montada.current || posicao() < 0) return;
      saindo.current = true;
      // Over another conversation the notice would seem to speak of that one.
      if (tirar() && aviso) showToast({ message: aviso });
    },
    [posicao, tirar],
  );
};
