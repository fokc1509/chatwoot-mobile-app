import { useTailwind } from '@/theme/useTailwind';
import React from 'react';
import Svg, { Rect } from 'react-native-svg';
import { TabIconProps, tabIconCanvas } from './frame';

// Two stacked cards, in the same 48x40 canvas used by the other tab icons.
const CARDS_Y = [6.5, 18.5];

const LeadsIcon = ({ compact, filled }: TabIconProps & { filled: boolean }) => {
  const tailwind = useTailwind();
  const color = tailwind.color('text-gray-950');
  return (
    <Svg {...tabIconCanvas(compact, 48, 16)} fill="none">
      {CARDS_Y.map(y => (
        <Rect
          key={y}
          x="14.5"
          y={y}
          width="19"
          height="7"
          rx="2.4"
          fill={filled ? color : 'none'}
          stroke={color}
          strokeWidth="1.5"
        />
      ))}
    </Svg>
  );
};

export const LeadsIconOutline = (props: TabIconProps) => <LeadsIcon {...props} filled={false} />;

export const LeadsIconFilled = (props: TabIconProps) => <LeadsIcon {...props} filled />;
