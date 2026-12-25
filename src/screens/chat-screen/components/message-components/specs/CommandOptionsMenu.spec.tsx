import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';

import { CommandOptionsMenu } from '../CommandOptionsMenu';

// Read when the menu renders, so each test can pick the value.
const mockArqos = { ARQOS_HIDE_UPSTREAM_TEMPLATES: true };
jest.mock('@/constants/arqos', () => ({
  get ARQOS_HIDE_UPSTREAM_TEMPLATES() {
    return mockArqos.ARQOS_HIDE_UPSTREAM_TEMPLATES;
  },
}));

jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  const animation = { springify: () => animation, mass: () => animation } as Record<
    string,
    () => unknown
  >;
  animation.damping = () => animation;
  animation.stiffness = () => animation;
  return {
    __esModule: true,
    default: { View },
    SlideInDown: animation,
    SlideOutDown: animation,
  };
});
jest.mock('@react-native-documents/picker', () => ({ types: {}, errorCodes: {} }));
jest.mock('react-native-image-picker', () => ({}));
jest.mock('react-native-permissions', () => ({ PERMISSIONS: {}, RESULTS: {} }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ bottom: 0 }),
}));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
jest.mock('@/components-next/common', () => ({ Icon: 'Icon' }));
jest.mock('@/svg-icons', () => ({
  AttachFileIcon: 'AttachFileIcon',
  CameraIcon: 'CameraIcon',
  MacrosIcon: 'MacrosIcon',
  PhotosIcon: 'PhotosIcon',
  WhatsAppMonochromeIcon: 'WhatsAppMonochromeIcon',
}));
jest.mock('@/context', () => ({
  useChatWindowContext: () => ({ conversationId: 1 }),
  useRefsContext: () => ({
    macrosListSheetRef: { current: null },
    whatsAppTemplatesSheetRef: { current: null },
  }),
}));
jest.mock('@/hooks', () => ({
  useAppDispatch: () => jest.fn(),
  useAppSelector: (selector: (state: unknown) => unknown) => selector({}),
}));
jest.mock('@/store/conversation/sendMessageSlice', () => ({ updateAttachments: jest.fn() }));
jest.mock('@/store/conversation/conversationSelectors', () => ({
  selectConversationById: () => ({ id: 1, inboxId: 5 }),
}));
jest.mock('@/store/inbox/inboxSelectors', () => ({
  selectInboxById: () => ({ id: 5, channelType: 'Channel::Whatsapp' }),
}));
jest.mock('@/utils', () => ({
  isAWhatsAppChannel: () => true,
  useHaptic: () => jest.fn(),
  useScaleAnimation: () => ({ animatedStyle: {}, handlers: {} }),
}));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/navigation/split/SplitViewContext', () => ({ useSplitView: () => null }));

const titles = () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<CommandOptionsMenu />);
  });
  return renderer.root.findAllByType(Text).map(node => node.props.children);
};

describe('CommandOptionsMenu on a WhatsApp inbox', () => {
  it('does not offer the upstream templates while Arqos hides them', () => {
    mockArqos.ARQOS_HIDE_UPSTREAM_TEMPLATES = true;
    expect(titles()).toEqual([
      'CONVERSATION_ATTACHMENT.OPTIONS.PHOTOS',
      'CONVERSATION_ATTACHMENT.OPTIONS.CAMERA',
      'CONVERSATION_ATTACHMENT.OPTIONS.ATTACH_FILE',
      'CONVERSATION_ATTACHMENT.OPTIONS.MACROS',
    ]);
  });

  it('offers them again when the constant is off', () => {
    mockArqos.ARQOS_HIDE_UPSTREAM_TEMPLATES = false;
    expect(titles()).toContain('CONVERSATION_ATTACHMENT.OPTIONS.WHATSAPP_TEMPLATES');
  });
});
