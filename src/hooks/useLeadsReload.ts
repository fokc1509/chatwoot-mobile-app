import { useEffect } from 'react';

import { useAppDispatch, useAppSelector } from '@/hooks';
import { interfaceKey, selectNovaInterface } from '@/store/arqos-interface/arqosInterfaceSelectors';
import { fetchLeads } from '@/store/lead/leadActions';
import { leadReload } from '@/store/lead/leadReload';
import { selectLeadEventMatters } from '@/store/lead/leadSelectors';

/** Keeps the broker's leads fresh while the new interface is on, starting over on account change. */
export const useLeadsReload = (): void => {
  const dispatch = useAppDispatch();
  const key = useAppSelector(interfaceKey);
  const novaInterface = useAppSelector(selectNovaInterface);

  useEffect(() => {
    if (!novaInterface) return;
    leadReload.start({
      load: () => dispatch(fetchLeads()).unwrap(),
      interessa: event => dispatch((_, getState) => selectLeadEventMatters(getState(), event)),
    });
    return () => leadReload.stop();
  }, [key, novaInterface, dispatch]);
};
