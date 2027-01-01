import React from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

import { IconProps } from '../../types';

export const AlarmIcon = ({ stroke = '#858585', strokeWidth = '1.8' }: IconProps): JSX.Element => {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="13" r="7" stroke={stroke} strokeWidth={strokeWidth} />
      <Path
        d="M12 9.5V13L14.3 14.6M5 3.5L2.5 6M19 3.5L21.5 6"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
};
