import React from 'react';
import { Text, View } from 'react-native';

import i18n from '@/i18n';
import type { Lead } from '@/store/lead/leadTypes';
import { useTailwind } from '@/theme/useTailwind';

import { linhaDeEstado } from '../viewModel/leadTexto';
import { TONES } from '../viewModel/leadTones';

/** How the lead is and what was last said: all there is of one with the IA, which cannot be opened. */
export const LeadResumoIA = ({ lead, agora }: { lead: Lead; agora: number }) => {
  const tailwind = useTailwind();
  const texto = 'text-[16px] leading-[22px]';
  const fala = lead.ultima_fala?.texto;
  return (
    <View style={tailwind.style('gap-3.5 px-4 pt-5 pb-5')}>
      <Text style={tailwind.style(texto, 'font-inter-580-24 text-slate-950')}>
        {linhaDeEstado(lead, agora)}
      </Text>
      {fala ? (
        <Text style={tailwind.style(texto, 'font-inter-normal-20 text-slate-900')}>{fala}</Text>
      ) : null}
      {lead.pode_abrir ? null : (
        <View style={tailwind.style('p-3.5 rounded-[12px]', TONES.azul.fundo)}>
          <Text style={tailwind.style(texto, 'font-inter-normal-20', TONES.azul.texto)}>
            {i18n.t('ARQOS_LEADS.PAINEL.COM_IA_RESUMO')}
          </Text>
        </View>
      )}
    </View>
  );
};
