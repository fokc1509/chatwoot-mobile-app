import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import React from 'react';
import { ActivityIndicator, View } from 'react-native';

import { useAppSelector } from '@/hooks';
import ChatScreen from '@/screens/chat-screen/ChatScreen';
import { LeadScreen } from '@/screens/leads/LeadScreen';
import { interfaceKey } from '@/store/arqos-interface/arqosInterfaceSelectors';
import { useTailwind } from '@/theme/useTailwind';

import type { TabBarExcludedScreenParamList } from './tabs/AppTabs';
import { useLeadRoute } from './useLeadRoute';

type ConversationRouteProps = NativeStackScreenProps<TabBarExcludedScreenParamList, 'ChatScreen'>;

/**
 * The `ChatScreen` route, where every card, push, link and call leads: the lead screen for a lead of
 * the broker, the chat for everything else and for the old interface.
 */
export const ConversationRoute = (props: ConversationRouteProps) => {
  const tailwind = useTailwind();
  const { conversationId } = props.route.params;
  const situacao = useLeadRoute(conversationId);
  const dono = useAppSelector(interfaceKey);

  if (situacao === 'conversa') return <ChatScreen {...props} />;
  if (situacao === 'conferindo') {
    return (
      <View style={tailwind.style('flex-1 items-center justify-center bg-white')}>
        <ActivityIndicator color={tailwind.color('text-slate-900')} />
      </View>
    );
  }
  // A push can reuse this route for another conversation or account: nothing of the previous stays.
  return <LeadScreen key={`${dono}|${conversationId}`} {...props} situacao={situacao} />;
};
