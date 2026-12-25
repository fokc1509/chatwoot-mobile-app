import React from 'react';
import Svg, { Path } from 'react-native-svg';

import { IconProps } from '../../types';

export const HourglassIcon = ({
  stroke = '#858585',
  strokeWidth = '1.5',
}: IconProps): JSX.Element => {
  return (
    <Svg width="100%" height="100%" viewBox="0 0 24 24" fill="none">
      <Path
        d="M5 22H19M5 2H19M17 22V17.828C17 17.2976 16.7893 16.7889 16.414 16.414L12 12L7.586 16.414C7.2107 16.7889 7 17.2976 7 17.828V22M7 2V6.172C7 6.7024 7.2107 7.2111 7.586 7.586L12 12L16.414 7.586C16.7893 7.2111 17 6.7024 17 6.172V2"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
};
