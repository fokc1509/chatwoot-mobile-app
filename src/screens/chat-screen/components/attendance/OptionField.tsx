import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { OptionSheet, type SheetOption } from '@/screens/meta-templates/components/OptionSheet';
import { useTailwind } from '@/theme/useTailwind';

interface OptionFieldProps {
  label: string;
  placeholder: string;
  value: string;
  /** Text of the current value; it may be a date beyond the listed ones. */
  valueLabel: string;
  options: SheetOption[];
  disabled: boolean;
  /** Long text takes more lines instead of being cut, in a colour that reads well. */
  wrap?: boolean;
  /** Before the list opens. */
  onOpen?: () => void;
  onChange: (value: string) => void;
}

/**
 * Row opening an OptionSheet. The sheet is a child of the shell's Modal, not a sibling:
 * iOS then presents it on top of the open modal.
 */
export const OptionField = ({
  label,
  placeholder,
  value,
  valueLabel,
  options,
  disabled,
  wrap = false,
  onOpen,
  onChange,
}: OptionFieldProps) => {
  const tailwind = useTailwind();
  const [open, setOpen] = useState(false);
  const display = valueLabel || placeholder;

  return (
    <View>
      <Text style={tailwind.style('text-sm font-inter-medium-24 text-gray-950')}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${display}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => {
          onOpen?.();
          setOpen(true);
        }}
        style={({ pressed }) =>
          tailwind.style(
            'mt-2 px-3 py-3 flex-row items-center rounded-[12px] border border-blackA-A4',
            pressed ? 'bg-gray-50' : '',
          )
        }>
        <Text
          numberOfLines={wrap ? undefined : 1}
          style={tailwind.style(
            'flex-1 text-md',
            value ? 'text-gray-950' : wrap ? 'text-gray-900' : 'text-gray-700',
          )}>
          {display}
        </Text>
        <Text style={tailwind.style('text-md text-gray-700')}>▾</Text>
      </Pressable>
      <OptionSheet
        visible={open}
        title={label}
        options={options}
        selected={value || null}
        onSelect={onChange}
        onClose={() => setOpen(false)}
      />
    </View>
  );
};
