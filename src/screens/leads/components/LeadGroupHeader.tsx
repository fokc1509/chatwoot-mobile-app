import React from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components-next/common/icon';
import { CaretRight } from '@/svg-icons';
import { useTailwind } from '@/theme/useTailwind';

import type { GrupoRow, SubgrupoRow } from '../viewModel/leadListViewModel';
import { TONES } from '../viewModel/leadTones';

interface LeadGroupHeaderProps {
  grupo: GrupoRow;
  /** The first group needs no distance from the one above. */
  primeiro: boolean;
  onAlternar: () => void;
}

export const LeadGroupHeader = ({ grupo, primeiro, onAlternar }: LeadGroupHeaderProps) => {
  const tailwind = useTailwind();
  const { titulo, tom, total, recolhivel, aberto } = grupo;
  const { fundo, texto, ponto } = TONES[tom];
  const linha = 'flex-row items-center gap-2 pb-2';

  const conteudo = (
    <>
      <View style={tailwind.style('h-2 w-2 rounded-full', ponto)} />
      <Text
        style={tailwind.style(
          'shrink text-[15px] leading-[20px] font-inter-580-24 text-slate-950',
        )}>
        {titulo}
      </Text>
      <View style={tailwind.style('px-[7px] py-px rounded-[6px]', fundo)}>
        <Text style={tailwind.style('text-[13px] leading-[18px] font-inter-medium-24', texto)}>
          {total}
        </Text>
      </View>
    </>
  );

  return (
    <View style={tailwind.style(!primeiro && 'pt-3')}>
      {recolhivel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: aberto }}
          onPress={onAlternar}
          style={tailwind.style(linha, 'min-h-[44px]')}>
          {conteudo}
          <Icon
            size={18}
            style={aberto ? { transform: [{ rotate: '90deg' }] } : undefined}
            icon={<CaretRight stroke={tailwind.color('text-slate-900')} />}
          />
        </Pressable>
      ) : (
        <View accessible accessibilityRole="header" style={tailwind.style(linha, 'min-h-[40px]')}>
          {conteudo}
        </View>
      )}
    </View>
  );
};

export const LeadSubgroupHeader = ({ subgrupo }: { subgrupo: SubgrupoRow }) => {
  const tailwind = useTailwind();
  return (
    <Text
      accessibilityRole="header"
      style={tailwind.style(
        'pt-1 pb-2 text-[14px] leading-[20px] font-inter-medium-24 text-slate-900',
      )}>
      {`${subgrupo.titulo} · ${subgrupo.total}`}
    </Text>
  );
};
