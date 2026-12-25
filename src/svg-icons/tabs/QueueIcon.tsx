import { useTailwind } from '@/theme/useTailwind';
import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';
import { TabIconProps, tabIconCanvas } from './frame';

// Ordered-list / queue glyph: three stacked rows, each with a leading marker
// dot and a horizontal line, in the same 48x40 canvas used by the other tab icons.
const ROWS_Y = [9, 16, 23];
const LINES_PATH = ROWS_Y.map(y => `M20.5 ${y}H34.5`).join('');

export const QueueIconOutline = ({ compact }: TabIconProps = {}) => {
  const tailwind = useTailwind();
  const color = tailwind.color('text-gray-950');
  return (
    <Svg {...tabIconCanvas(compact, 48, 16)} fill="none">
      {ROWS_Y.map(y => (
        <Circle key={y} cx="15" cy={y} r="2" stroke={color} strokeWidth="1.5" />
      ))}
      <Path d={LINES_PATH} stroke={color} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  );
};

export const QueueIconFilled = ({ compact }: TabIconProps = {}) => {
  const tailwind = useTailwind();
  const color = tailwind.color('text-gray-950');
  return (
    <Svg {...tabIconCanvas(compact, 48, 16)} fill="none">
      {ROWS_Y.map(y => (
        <Circle key={y} cx="15" cy={y} r="2" fill={color} stroke={color} strokeWidth="1.5" />
      ))}
      <Path d={LINES_PATH} stroke={color} strokeWidth="2.5" strokeLinecap="round" />
    </Svg>
  );
};
