import React from 'react';
import { Pressable, Text, View } from 'react-native';

import i18n from '@/i18n';
import { useTailwind } from '@/theme/useTailwind';

export type AbaDoLead = 'conversa' | 'ficha';

const ABAS: { id: AbaDoLead; rotuloKey: string }[] = [
  { id: 'conversa', rotuloKey: 'ARQOS_LEADS.PAINEL.CONVERSA' },
  { id: 'ficha', rotuloKey: 'ARQOS_LEADS.PAINEL.FICHA' },
];

interface LeadTabsProps {
  aba: AbaDoLead;
  onTrocar: (aba: AbaDoLead) => void;
}

export const LeadTabs = ({ aba, onTrocar }: LeadTabsProps) => {
  const tailwind = useTailwind();
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={i18n.t('ARQOS_LEADS.PAINEL.ABAS')}
      style={tailwind.style('flex-row p-0.5 rounded-[11px] bg-slate-200')}>
      {ABAS.map(({ id, rotuloKey }) => {
        const ativa = id === aba;
        return (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityState={{ selected: ativa }}
            // With the frame around it, 44 in height.
            hitSlop={{ top: 2, bottom: 2 }}
            onPress={() => onTrocar(id)}
            style={tailwind.style(
              'min-h-[40px] justify-center px-4 rounded-[9px]',
              ativa && (tailwind.isDark ? 'bg-slate-400' : 'bg-white'),
            )}>
            <Text
              style={tailwind.style(
                'text-[15px] leading-[20px] font-inter-medium-24',
                ativa ? 'text-slate-950' : 'text-slate-900',
              )}>
              {i18n.t(rotuloKey)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
};
