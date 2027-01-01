import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useAppDispatch, useAppSelector } from '@/hooks';
import { arqosInterfaceActions } from '@/store/arqos-interface/arqosInterfaceActions';
import { interfaceKey } from '@/store/arqos-interface/arqosInterfaceSelectors';

/**
 * Checks access to the new interface on mount, whenever the current account changes and
 * whenever the app returns to the foreground.
 */
export const useArqosInterfaceAccess = (): void => {
  const dispatch = useAppDispatch();
  const key = useAppSelector(interfaceKey);

  useEffect(() => {
    dispatch(arqosInterfaceActions.checkAccess());
    const subscription = AppState.addEventListener('change', status => {
      if (status === 'active') dispatch(arqosInterfaceActions.checkAccess());
    });
    return () => subscription.remove();
  }, [key, dispatch]);
};
