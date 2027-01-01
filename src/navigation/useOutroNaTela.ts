import { NavigationContainerRefContext } from '@react-navigation/native';
import { useCallback, useContext, useEffect, useRef } from 'react';

/** Tells whether the lead screen in sight, if any, is of another lead. */
export const useOutroNaTela = () => {
  const navigation = useContext(NavigationContainerRefContext);
  return useCallback(
    (displayId: number): boolean => {
      const rotas = navigation?.getRootState()?.routes ?? [];
      const conversa = rotas.filter(({ name }) => name === 'ChatScreen').pop();
      const params = conversa?.params as { conversationId?: number | string } | undefined;
      return !!conversa && Number(params?.conversationId) !== displayId;
    },
    [navigation],
  );
};

/**
 * Calls `aoMudar` when the screens change, with the question above: a notification opens another
 * lead under a modal, which would seem to be of that one.
 */
export const useAoMudarDeTela = (
  aoMudar: (outroNaTela: (displayId: number) => boolean) => void,
): void => {
  const navigation = useContext(NavigationContainerRefContext);
  const outroNaTela = useOutroNaTela();
  const ultimo = useRef(aoMudar);
  useEffect(() => {
    ultimo.current = aoMudar;
  });
  useEffect(
    () => navigation?.addListener('state', () => ultimo.current(outroNaTela)),
    [navigation, outroNaTela],
  );
};
