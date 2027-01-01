import { useArqosInterfaceAccess } from '@/hooks/useArqosInterfaceAccess';

/**
 * Keeps the access to the new interface up to date while logged in. Lives beside the navigator
 * because a push can open a conversation without mounting `Tabs`.
 */
export const ArqosInterfaceHost = () => {
  useArqosInterfaceAccess();
  return null;
};
