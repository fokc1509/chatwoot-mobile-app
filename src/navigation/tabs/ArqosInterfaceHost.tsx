import { useArqosInterfaceAccess } from '@/hooks/useArqosInterfaceAccess';
import { useLeadsReload } from '@/hooks/useLeadsReload';

/**
 * Keeps the access to the new interface, and the leads, up to date while logged in. Lives beside
 * the navigator because a push can open a conversation without mounting `Tabs`.
 */
export const ArqosInterfaceHost = () => {
  useArqosInterfaceAccess();
  useLeadsReload();
  return null;
};
