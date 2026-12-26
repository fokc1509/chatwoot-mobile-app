import React from 'react';
import { Text, View } from 'react-native';

import { Button } from '@/components-next/button';
import { useAppSelector } from '@/hooks';
import i18n from '@/i18n';
import { selectCurrentState } from '@/store/conversation/conversationHeaderSlice';
import { useTailwind } from '@/theme/useTailwind';
import { useTabBarHeight } from '@/utils';

import { CARD_SHADOW } from './constants/callTheme';
import { useFullScreenCallPrompt } from './hooks/useFullScreenCallPrompt';

/** Floats above the tab bar; the screen behind it stays usable. */
export const FullScreenCallPrompt = () => {
  const tailwind = useTailwind();
  const tabBarHeight = useTabBarHeight();
  // The bulk actions take the place of the tab bar.
  const isSelecting = useAppSelector(selectCurrentState) === 'Select';
  const { isVisible, openSettings, dismiss } = useFullScreenCallPrompt();

  if (!isVisible || isSelecting) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        tailwind.style('absolute left-3 right-3 p-4 rounded-2xl bg-white border border-blackA-A3'),
        CARD_SHADOW,
        { bottom: tabBarHeight + 12 },
      ]}>
      <Text style={tailwind.style('text-base font-inter-580-24 text-gray-950')}>
        {i18n.t('CONVERSATION.CALLS.ARQOS.FULL_SCREEN_TITLE')}
      </Text>
      <Text style={tailwind.style('pt-1 text-md leading-5 font-inter-420-20 text-gray-900')}>
        {i18n.t('CONVERSATION.CALLS.ARQOS.FULL_SCREEN_BODY')}
      </Text>
      <View style={tailwind.style('pt-4 gap-2')}>
        <Button
          text={i18n.t('CONVERSATION.VOICE_WIDGET.OPEN_SETTINGS')}
          handlePress={openSettings}
        />
        <Button
          variant="secondary"
          text={i18n.t('CONVERSATION.VOICE_WIDGET.NOT_NOW')}
          handlePress={dismiss}
        />
      </View>
    </View>
  );
};
