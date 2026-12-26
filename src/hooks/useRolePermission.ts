import { useAppSelector } from '@/hooks';
import { selectUser } from '@/store/auth/authSelectors';
import type { RolePermissionRule } from '@/utils/rolePermissions';

/** Applies a rule of `rolePermissions` to the signed-in user in the active account. */
export const useRolePermission = (rule: RolePermissionRule): boolean => {
  const user = useAppSelector(selectUser);
  return rule(user, user?.account_id ?? null);
};
