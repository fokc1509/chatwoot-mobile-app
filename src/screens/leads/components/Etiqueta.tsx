import React from 'react';
import { Text, View } from 'react-native';

import { useTailwind } from '@/theme/useTailwind';

import { TONES, type Tone } from '../viewModel/leadTones';

interface EtiquetaProps {
  texto: string;
  tom: Tone;
  ponto?: boolean;
}

/** A label of the card. The colour only reinforces what the text already says. */
export const Etiqueta = ({ texto, tom, ponto = false }: EtiquetaProps) => {
  const tailwind = useTailwind();
  const tone = TONES[tom];
  // In dark the card itself has the background of this tone.
  const fundo = tailwind.isDark && tom === 'ardosia' ? 'bg-slate-300' : tone.fundo;
  return (
    <View
      style={tailwind.style(
        'max-w-full flex-row items-center gap-1.5 px-2 py-[3px] rounded-[6px]',
        fundo,
      )}>
      {ponto ? <View style={tailwind.style('h-1.5 w-1.5 rounded-full', tone.ponto)} /> : null}
      <Text
        style={tailwind.style(
          'shrink text-[13px] leading-[18px] font-inter-normal-20',
          tone.texto,
        )}>
        {texto}
      </Text>
    </View>
  );
};
