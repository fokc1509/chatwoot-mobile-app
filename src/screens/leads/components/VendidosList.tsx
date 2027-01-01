import React from 'react';
import { Text, View } from 'react-native';

import i18n from '@/i18n';
import type { Vendido } from '@/store/lead/leadTypes';
import { useTailwind } from '@/theme/useTailwind';

import { diaDoAno, empreendimentoDe } from '../viewModel/leadTexto';

/** The broker's latest sales, only to look at. */
export const VendidosList = ({ vendidos }: { vendidos: Vendido[] }) => {
  const tailwind = useTailwind();
  const texto = 'text-[14px] leading-[20px]';
  return (
    <View style={tailwind.style('mt-3 gap-1 p-3 rounded-[12px] border border-slate-300')}>
      <Text
        accessibilityRole="header"
        style={tailwind.style(texto, 'font-inter-580-24 text-slate-950')}>
        {i18n.t('ARQOS_LEADS.VENDIDOS.TITULO')}
      </Text>
      {vendidos.map(vendido => {
        const empreendimento = empreendimentoDe(vendido);
        return (
          <View
            key={vendido.display_id}
            accessible
            style={tailwind.style('flex-row justify-between gap-3')}>
            <View style={tailwind.style('shrink flex-row flex-wrap gap-x-1.5')}>
              {vendido.nome ? (
                <Text style={tailwind.style(texto, 'font-inter-normal-20 text-slate-950')}>
                  {vendido.nome}
                </Text>
              ) : null}
              {empreendimento ? (
                <Text style={tailwind.style(texto, 'font-inter-normal-20 text-slate-900')}>
                  {empreendimento}
                </Text>
              ) : null}
            </View>
            <Text style={tailwind.style(texto, 'font-inter-normal-20 text-slate-900')}>
              {diaDoAno(vendido.vendido_em)}
            </Text>
          </View>
        );
      })}
    </View>
  );
};
