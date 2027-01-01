import { useTailwind } from '@/theme/useTailwind';
import Animated from 'react-native-reanimated';

import { ReplyBoxContainer } from './components';
import { MessagesListContainer } from './components';
import { ARQOS_HIDE_UPSTREAM_TEMPLATES } from '@/constants/arqos';
import { MacrosList } from './components/macros/MacrosList';
import { WhatsAppTemplatesList } from './components/whatsapp-templates';

/**
 * The chat below the header. It needs `ChatWindowProvider` for the same conversation and the
 * refs of `RefsProvider` or `ChatRefsProvider` around it.
 */
export const ChatWindow = ({ conversationId }: { conversationId: number }) => {
  const tailwind = useTailwind();
  return (
    <Animated.View style={tailwind.style('flex-1')}>
      <MessagesListContainer />
      <ReplyBoxContainer />
      <MacrosList conversationId={conversationId} />
      {ARQOS_HIDE_UPSTREAM_TEMPLATES ? null : (
        <WhatsAppTemplatesList conversationId={conversationId} />
      )}
    </Animated.View>
  );
};
