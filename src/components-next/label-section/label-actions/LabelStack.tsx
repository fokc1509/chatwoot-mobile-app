import { useTailwind } from '@/theme/useTailwind';
import React from 'react';
import { ScrollView } from 'react-native';

import { Label } from '@/types';
import { LabelCell } from '../LabelCell';

type LabelStackProps = {
  filteredLabels: Label[];
  selectedLabels: string[];
  handleLabelPress: (label: string) => void;
  /** Selected labels the user may not take off. */
  lockedLabels?: string[];
  isStandAloneComponent?: boolean;
};

export const LabelStack = (props: LabelStackProps) => {
  const tailwind = useTailwind();
  const {
    filteredLabels,
    selectedLabels,
    isStandAloneComponent = true,
    handleLabelPress,
    lockedLabels = [],
  } = props;

  return (
    <ScrollView showsVerticalScrollIndicator={false} style={tailwind.style('my-1 pl-3')}>
      {filteredLabels.map((value, index) => {
        return (
          <LabelCell
            key={index}
            {...{ value, index }}
            handleLabelPress={handleLabelPress}
            isActive={selectedLabels.includes(value.title)}
            isDisabled={selectedLabels.includes(value.title) && lockedLabels.includes(value.title)}
            isLastItem={index === filteredLabels.length - 1 && isStandAloneComponent ? true : false}
          />
        );
      })}
    </ScrollView>
  );
};
