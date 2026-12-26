import React from 'react';
import { TextInput, type TextInputProps } from 'react-native';

import { useTailwind } from '@/theme/useTailwind';

/** Plain bordered input used by every field of the fill screen. */
export const FieldInput = ({ multiline, style, ...props }: TextInputProps) => {
  const tailwind = useTailwind();
  return (
    <TextInput
      {...props}
      multiline={multiline}
      placeholderTextColor={tailwind.color(tailwind.isDark ? 'text-gray-700' : 'text-gray-600')}
      keyboardAppearance={tailwind.isDark ? 'dark' : 'light'}
      textAlignVertical={multiline ? 'top' : 'center'}
      style={[
        tailwind.style(
          'px-3 py-2.5 rounded-[10px] border-[1px] border-blackA-A6 bg-white text-base text-gray-950',
          multiline ? 'min-h-[88px]' : '',
        ),
        style,
      ]}
    />
  );
};
