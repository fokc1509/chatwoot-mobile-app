import { useEffect } from 'react';

import { useAppDispatch, useAppSelector } from '@/hooks';
import { interfaceKey, selectNovaInterface } from '@/store/arqos-interface/arqosInterfaceSelectors';
import { selectAuthHeaders } from '@/store/auth/authSelectors';
import { fetchLeads } from '@/store/lead/leadActions';
import { leadReload } from '@/store/lead/leadReload';
import { selectLeadEventMatters } from '@/store/lead/leadSelectors';

/**
 * Keeps the broker's leads fresh while the new interface is on, starting over on account change and
 * on sign-in.
 */
export const useLeadsReload = (): void => {
  const dispatch = useAppDispatch();
  const key = useAppSelector(interfaceKey);
  const novaInterface = useAppSelector(selectNovaInterface);
  // Only a sign-in replaces them. It empties the list, also when the user is the same.
  const session = useAppSelector(selectAuthHeaders);

  useEffect(() => {
    if (!novaInterface) return;
    leadReload.start({
      load: () => dispatch(fetchLeads()).unwrap(),
      interessa: event => dispatch((_, getState) => selectLeadEventMatters(getState(), event)),
    });
    return () => leadReload.stop();
  }, [key, session, novaInterface, dispatch]);
};
