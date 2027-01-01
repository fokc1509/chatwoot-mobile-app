import React from 'react';
import { Text, View } from 'react-native';

import i18n from '@/i18n';
import type { Lead } from '@/store/lead/leadTypes';
import { useTailwind } from '@/theme/useTailwind';

import { nomeDaEtapa } from '../viewModel/leadTexto';

const ETAPAS = ['atendimento', 'visita_marcada', 'visitou', 'proposta', 'venda'];

/** Where the lead is in the sale: five marks, and only the current stage and the next in words. */
export const EtapaFaixa = ({ etapa, negociacao }: Pick<Lead, 'etapa' | 'negociacao'>) => {
  const tailwind = useTailwind();
  const atual = ETAPAS.indexOf(etapa);
  if (atual < 0) return null;

  // The situation in the CRM only says something during the negotiation.
  const situacao = etapa === 'proposta' && negociacao ? nomeDaEtapa(negociacao) : '';
  const seguinte = ETAPAS[atual + 1];
  const nome = nomeDaEtapa(etapa);
  const resto = [
    situacao,
    seguinte && i18n.t('ARQOS_LEADS.PAINEL.DEPOIS', { etapa: nomeDaEtapa(seguinte) }),
  ].filter(Boolean);

  return (
    <View
      accessible
      accessibilityLabel={`${i18n.t('ARQOS_LEADS.PAINEL.ETAPA')}: ${[nome, ...resto].join(', ')}`}>
      <View style={tailwind.style('flex-row gap-[5px] pb-1.5')}>
        {ETAPAS.map((id, indice) => (
          <View
            key={id}
            style={tailwind.style(
              'flex-1 h-[4px] rounded-[2px]',
              indice <= atual ? 'bg-teal-700' : 'bg-slate-400',
            )}
          />
        ))}
      </View>
      <Text
        style={tailwind.style('text-[13px] leading-[18px] font-inter-normal-20 text-slate-900')}>
        <Text style={tailwind.style('font-inter-580-24 text-slate-950')}>{nome}</Text>
        {resto.map(parte => ` · ${parte}`).join('')}
      </Text>
    </View>
  );
};
