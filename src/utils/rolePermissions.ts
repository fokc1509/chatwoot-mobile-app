import type { User } from '@/types/User';
import { getCurrentAccount, getUserPermissions } from './permissionUtils';

export type RolePermissionRule = (
  user: User | null | undefined,
  accountId: number | null,
) => boolean;

/**
 * Same rule as the web client (cw-arqos `useCustomRolePermissions.js`): administrators and agents
 * without a custom role may do everything; a custom role needs the permission.
 */
const requiresPermission =
  (permission: string): RolePermissionRule =>
  (user, accountId) => {
    if (!user) return false;
    const account = getCurrentAccount(user, accountId);
    if (!account) return false;
    if (account.role === 'administrator') return true;
    if (!account.custom_role_id) return true;
    return getUserPermissions(user, accountId).includes(permission);
  };

export const canDirectDiscard = requiresPermission('conversation_direct_discard');
export const canChangeLabels = requiresPermission('conversation_label_manage');
export const canChangeAssignee = requiresPermission('conversation_agent_manage');
export const canChangeTeam = requiresPermission('conversation_team_manage');
export const canManageParticipants = requiresPermission('conversation_participant_manage');
export const canEditConversationAttributes = requiresPermission('conversation_attribute_manage');

/**
 * Who may take the `arqos` (not a lead) label off. Approximation of the server rule
 * (`Comercial::NaoLead.pode_desmarcar?`): its supervisor list may come from an ENV the client
 * cannot see, so a supervisor listed only there finds the label locked here.
 */
export const canRemoveNotLeadLabel: RolePermissionRule = (user, accountId) => {
  if (!user) return false;
  return (
    getCurrentAccount(user, accountId)?.role === 'administrator' ||
    getUserPermissions(user, accountId).includes('approve_followup_requests')
  );
};
