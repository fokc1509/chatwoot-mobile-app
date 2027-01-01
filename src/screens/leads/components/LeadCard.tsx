import React from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components-next/common/icon';
import i18n from '@/i18n';
import type { Lead } from '@/store/lead/leadTypes';
import { AlarmIcon, HourglassIcon } from '@/svg-icons';
import { useTailwind } from '@/theme/useTailwind';

import { cartaoDoLead } from '../viewModel/leadTexto';
import { Etiqueta } from './Etiqueta';

interface LeadCardProps {
  lead: Lead;
  agora: number;
  onAbrir: (displayId: number) => void;
  onLembrar: (displayId: number) => void;
}

export const LeadCard = ({ lead, agora, onAbrir, onLembrar }: LeadCardProps) => {
  const tailwind = useTailwind();
  const cartao = cartaoDoLead(lead, agora);
  const podeLembrar = lead.coluna !== 'com_ia';
  const secundario = 'text-[13px] leading-[18px] font-inter-normal-20 text-slate-900';

  return (
    <View style={tailwind.style('pb-2')}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={cartao.rotulo || undefined}
        onPress={() => onAbrir(lead.display_id)}
        style={({ pressed }) => [
          tailwind.style(
            'min-h-[44px] gap-1 p-3 rounded-[12px] border border-slate-300',
            tailwind.isDark ? 'bg-slate-100' : 'bg-white',
            // With no name, the alarm is beside whatever comes first.
            podeLembrar && !cartao.nome && 'pr-11',
          ),
          pressed && tailwind.style('opacity-70'),
        ]}>
        {cartao.nome ? (
          <Text
            style={tailwind.style(
              'text-[16px] leading-[21px] font-inter-580-24 text-slate-950',
              podeLembrar && 'pr-9',
            )}>
            {cartao.nome}
          </Text>
        ) : null}
        {cartao.fala ? (
          <Text
            numberOfLines={1}
            style={tailwind.style(
              'text-[15px] leading-[20px] font-inter-normal-20 text-slate-900',
            )}>
            {cartao.fala}
          </Text>
        ) : null}
        {cartao.empreendimento ? (
          <Text style={tailwind.style(secundario)}>{cartao.empreendimento}</Text>
        ) : null}
        <View style={tailwind.style('mt-1 flex-row flex-wrap items-center gap-x-2 gap-y-1.5')}>
          {cartao.prazo ? <Etiqueta tom="vermelho" texto={cartao.prazo} /> : null}
          {cartao.estado ? <Etiqueta tom={cartao.tom} texto={cartao.estado} ponto /> : null}
          {cartao.semConfirmacao ? <Etiqueta tom="ardosia" texto={cartao.semConfirmacao} /> : null}
          {cartao.visitaVencida ? (
            <Etiqueta tom="ambar" texto={cartao.visitaVencida} ponto />
          ) : null}
          {cartao.acao ? (
            <Text
              style={tailwind.style('text-[13px] leading-[18px] font-inter-580-24 text-slate-950')}>
              {cartao.acao}
            </Text>
          ) : null}
          {cartao.anotacao ? (
            <Text numberOfLines={2} style={tailwind.style(secundario)}>
              {cartao.anotacao}
            </Text>
          ) : null}
          {cartao.lembrete ? (
            <Text style={tailwind.style(secundario)}>{cartao.lembrete}</Text>
          ) : null}
          {cartao.selo ? (
            <View
              style={tailwind.style(
                'max-w-full flex-row items-center gap-1 px-2 py-0.5 rounded-[6px] border border-slate-600',
              )}>
              <Icon
                size={12}
                icon={<HourglassIcon stroke={tailwind.color('text-slate-950')} strokeWidth="2" />}
              />
              <Text
                style={tailwind.style(
                  'shrink text-[13px] leading-[18px] font-inter-normal-20 text-slate-950',
                )}>
                {cartao.selo}
              </Text>
            </View>
          ) : null}
        </View>
      </Pressable>
      {/* Beside the card and not inside it: a screen reader takes the card as one element. */}
      {podeLembrar ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[i18n.t('ARQOS_LEADS.ACAO.LEMBRAR'), cartao.nome]
            .filter(Boolean)
            .join(', ')}
          onPress={() => onLembrar(lead.display_id)}
          style={({ pressed }) => [
            tailwind.style('absolute top-0 right-0 h-[44px] w-[44px] items-center justify-center'),
            pressed && tailwind.style('opacity-50'),
          ]}>
          <Icon size={20} icon={<AlarmIcon stroke={tailwind.color('text-slate-900')} />} />
        </Pressable>
      ) : null}
    </View>
  );
};
