import type { User } from '@/types/User';
import {
  canChangeAssignee,
  canChangeLabels,
  canChangeTeam,
  canEditConversationAttributes,
  canManageParticipants,
  canRemoveNotLeadLabel,
} from '../rolePermissions';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

const userWith = (account: Record<string, unknown> | null): User =>
  ({
    id: 9,
    account_id: 7,
    accounts: account ? [{ id: 7, permissions: [], role: 'agent', ...account }] : [],
  }) as unknown as User;

describe.each([
  ['canChangeLabels', canChangeLabels, 'conversation_label_manage'],
  ['canChangeAssignee', canChangeAssignee, 'conversation_agent_manage'],
  ['canChangeTeam', canChangeTeam, 'conversation_team_manage'],
  ['canManageParticipants', canManageParticipants, 'conversation_participant_manage'],
  ['canEditConversationAttributes', canEditConversationAttributes, 'conversation_attribute_manage'],
])('%s', (_name, rule, permission) => {
  it('allows an agent without a custom role', () => {
    expect(rule(userWith({}), 7)).toBe(true);
    expect(rule(userWith({ custom_role_id: null }), 7)).toBe(true);
  });

  it('allows an administrator, even with a custom role', () => {
    expect(rule(userWith({ role: 'administrator', custom_role_id: 3 }), 7)).toBe(true);
  });

  it('allows a custom role that holds the permission', () => {
    expect(rule(userWith({ custom_role_id: 3, permissions: [permission] }), 7)).toBe(true);
  });

  it('refuses a custom role without the permission', () => {
    expect(rule(userWith({ custom_role_id: 3, permissions: ['conversation_manage'] }), 7)).toBe(
      false,
    );
  });

  it('refuses without the account or user', () => {
    expect(rule(userWith(null), 7)).toBe(false);
    expect(rule(null, 7)).toBe(false);
  });
});

describe('canRemoveNotLeadLabel', () => {
  it('allows administrators and holders of approve_followup_requests', () => {
    expect(canRemoveNotLeadLabel(userWith({ role: 'administrator' }), 7)).toBe(true);
    expect(
      canRemoveNotLeadLabel(
        userWith({ custom_role_id: 3, permissions: ['approve_followup_requests'] }),
        7,
      ),
    ).toBe(true);
  });

  it('refuses everyone else, including agents without a custom role', () => {
    expect(canRemoveNotLeadLabel(userWith({}), 7)).toBe(false);
    expect(
      canRemoveNotLeadLabel(
        userWith({ custom_role_id: 3, permissions: ['conversation_label_manage'] }),
        7,
      ),
    ).toBe(false);
    expect(canRemoveNotLeadLabel(null, 7)).toBe(false);
  });
});
