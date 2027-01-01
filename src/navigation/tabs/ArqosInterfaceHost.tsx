import { useArqosInterfaceAccess } from '@/hooks/useArqosInterfaceAccess';
import { useConversationCache } from '@/hooks/useConversationCache';
import { useLeadsReload } from '@/hooks/useLeadsReload';

/**
 * While logged in, keeps the access to the new interface and the leads up to date, and the saved
 * conversations few. Lives beside the navigator because a push can open a conversation without
 * mounting `Tabs`.
 */
export const ArqosInterfaceHost = () => {
  useArqosInterfaceAccess();
  useLeadsReload();
  useConversationCache();
  return null;
};
