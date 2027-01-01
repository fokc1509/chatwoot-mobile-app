import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { useTailwind } from '@/theme/useTailwind';

import type { Filtro } from '../viewModel/leadListViewModel';
import { TONES } from '../viewModel/leadTones';

interface LeadFiltersProps {
  filtros: Filtro[];
  ativo: string;
  onEscolher: (id: string) => void;
}

const Chip = ({
  filtro: { titulo, tom, total },
  escolhido,
  onPress,
}: {
  filtro: Filtro;
  escolhido: boolean;
  onPress: () => void;
}) => {
  const tailwind = useTailwind();
  const { fundo, texto, borda } = TONES[tom];
  // `text-white` stays white in dark, where the chosen filter is almost white.
  const textoEscolhido = tailwind.isDark ? 'text-slate-50' : 'text-white';
  const corDoTexto = tailwind.style(
    'text-[14px] leading-[20px] font-inter-medium-24',
    escolhido ? textoEscolhido : texto,
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: escolhido }}
      onPress={onPress}
      style={tailwind.style('min-h-[44px] justify-center')}>
      <View
        style={tailwind.style(
          'min-h-[36px] flex-row items-center gap-1.5 px-3 rounded-[10px] border',
          escolhido ? 'bg-slate-950 border-slate-950' : [fundo, borda],
        )}>
        <Text style={corDoTexto}>{titulo}</Text>
        <Text style={corDoTexto}>{total}</Text>
      </View>
    </Pressable>
  );
};

export const LeadFilters = ({ filtros, ativo, onEscolher }: LeadFiltersProps) => {
  const tailwind = useTailwind();
  return (
    <ScrollView
      horizontal
      keyboardShouldPersistTaps="handled"
      showsHorizontalScrollIndicator={false}
      style={tailwind.style('grow-0 shrink-0')}
      contentContainerStyle={tailwind.style('gap-2 px-4 pb-2')}>
      {filtros.map(filtro => (
        <Chip
          key={filtro.id}
          filtro={filtro}
          escolhido={filtro.id === ativo}
          onPress={() => onEscolher(filtro.id)}
        />
      ))}
    </ScrollView>
  );
};
