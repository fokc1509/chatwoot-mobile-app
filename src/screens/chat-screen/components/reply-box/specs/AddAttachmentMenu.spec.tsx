import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { AddAttachmentMenu } from '../AddAttachmentMenu';

// Read when the menu renders, so each test can pick the value.
const mockArqos = { ARQOS_HIDE_UPSTREAM_TEMPLATES: true };
jest.mock('@/constants/arqos', () => ({
  get ARQOS_HIDE_UPSTREAM_TEMPLATES() {
    return mockArqos.ARQOS_HIDE_UPSTREAM_TEMPLATES;
  },
}));

const mockKeys: string[] = [];
jest.mock('../replyMenuItem', () => ({
  renderItem: ({ key }: { key: string }) => {
    mockKeys.push(key);
    return null;
  },
}));
jest.mock('zeego/dropdown-menu', () => ({
  Root: 'Root',
  Trigger: 'Trigger',
  Content: 'Content',
  Group: 'Group',
}));
jest.mock('@/context', () => ({
  useChatWindowContext: () => ({ conversationId: 1 }),
  useRefsContext: () => ({ whatsAppTemplatesSheetRef: { current: null } }),
}));
jest.mock('@/hooks', () => ({
  useAppDispatch: () => jest.fn(),
  useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
}));
jest.mock('@/store/conversation/conversationSelectors', () => ({
  selectConversationById: () => ({ id: 1, inboxId: 5 }),
}));
jest.mock('@/store/inbox/inboxSelectors', () => ({
  selectInboxById: () => ({ id: 5, channelType: 'Channel::Whatsapp' }),
}));
jest.mock('@/utils', () => ({ isAWhatsAppChannel: () => true, useHaptic: () => jest.fn() }));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/navigation/split/SplitViewContext', () => ({ useSplitView: () => null }));
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn() }) }));
jest.mock('../../message-components/CommandOptionsMenu', () => ({}));

const menuKeys = () => {
  mockKeys.length = 0;
  act(() => {
    TestRenderer.create(<AddAttachmentMenu />);
  });
  return [...mockKeys];
};

describe('AddAttachmentMenu on a WhatsApp inbox', () => {
  it('does not offer the upstream templates while Arqos hides them', () => {
    mockArqos.ARQOS_HIDE_UPSTREAM_TEMPLATES = true;
    expect(menuKeys()).toEqual(['photos', 'camera', 'attach_file', 'macros']);
  });

  it('offers them again when the constant is off', () => {
    mockArqos.ARQOS_HIDE_UPSTREAM_TEMPLATES = false;
    expect(menuKeys()).toContain('whatsapp_templates');
  });
});
