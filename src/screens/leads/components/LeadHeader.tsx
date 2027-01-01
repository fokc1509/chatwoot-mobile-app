import React from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components-next/common/icon';
import { useAppSelector } from '@/hooks';
import i18n from '@/i18n';
import { useArqosCallButton } from '@/screens/call/hooks/useArqosCallButton';
import { selectInboxById } from '@/store/inbox/inboxSelectors';
import type { Lead } from '@/store/lead/leadTypes';
import { ChevronLeft, Overflow, PhoneOutlineIcon } from '@/svg-icons';
import { useTailwind } from '@/theme/useTailwind';
import type { Conversation } from '@/types/Conversation';

import { janelaDeResposta } from '../viewModel/janela';
import {
  empreendimentoDe,
  prazoDeDevolucao,
  textoDaJanela,
  voltaDoLancamento,
} from '../viewModel/leadTexto';
import { Etiqueta } from './Etiqueta';

interface BotaoProps {
  rotulo: string;
  icone: React.ReactElement;
  tamanho: number;
  onPress: () => void;
  desligado?: boolean;
}

const Botao = ({ rotulo, icone, tamanho, onPress, desligado = false }: BotaoProps) => {
  const tailwind = useTailwind();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={rotulo}
      accessibilityState={{ disabled: desligado }}
      disabled={desligado}
      onPress={onPress}
      style={tailwind.style(
        'h-[44px] w-[44px] items-center justify-center',
        desligado && 'opacity-40',
      )}>
      <Icon size={tamanho} icon={icone} />
    </Pressable>
  );
};

interface LeadHeaderProps {
  lead: Lead;
  /** Only once it may be shown: without it there is no one to call, and no window. */
  conversa?: Conversation;
  agora: number;
  /** With the keyboard open: only the name and the buttons. */
  compacto?: boolean;
  onVoltar: () => void;
  onMaisAcoes?: () => void;
}

export const LeadHeader = ({
  lead,
  conversa,
  agora,
  compacto = false,
  onVoltar,
  onMaisAcoes,
}: LeadHeaderProps) => {
  const tailwind = useTailwind();
  const ligacao = useArqosCallButton(conversa?.id);
  const inboxId = conversa?.inboxId;
  const inbox = useAppSelector(state => (inboxId ? selectInboxById(state, inboxId) : undefined));

  const empreendimento = empreendimentoDe(lead);
  const prazo = prazoDeDevolucao(lead, agora);
  const volta = voltaDoLancamento(lead, agora);
  const janela = conversa ? janelaDeResposta(conversa, inbox, agora) : null;
  const cor = tailwind.color('text-slate-950');

  return (
    <View>
      <View style={tailwind.style('flex-row items-center px-1')}>
        <Botao
          rotulo={i18n.t('CONVERSATION.HEADER.BACK')}
          icone={<ChevronLeft stroke={cor} />}
          tamanho={24}
          onPress={onVoltar}
        />
        <View style={tailwind.style('flex-1')}>
          <Text
            accessibilityRole="header"
            style={tailwind.style(
              'text-[17px] leading-[22px] font-inter-semibold-20 text-slate-950',
            )}>
            {lead.nome || i18n.t('ARQOS_LEADS.PAINEL.TITULO')}
          </Text>
          {empreendimento && !compacto ? (
            <Text
              style={tailwind.style(
                'text-[13px] leading-[18px] font-inter-normal-20 text-slate-900',
              )}>
              {empreendimento}
            </Text>
          ) : null}
        </View>
        {ligacao.isVisible ? (
          <Botao
            rotulo={i18n.t(
              ligacao.isApproved
                ? 'CONVERSATION.CALLS.ARQOS.CALL_AUTHORIZED'
                : 'LIGACOES.ACTIONS.LIGAR',
            )}
            icone={
              <PhoneOutlineIcon
                stroke={ligacao.isApproved ? tailwind.color('text-teal-900') : cor}
              />
            }
            tamanho={22}
            onPress={ligacao.call}
            desligado={ligacao.isBusy}
          />
        ) : null}
        {conversa && onMaisAcoes ? (
          <Botao
            rotulo={i18n.t('ARQOS_LEADS.PAINEL.MAIS_ACOES')}
            icone={<Overflow stroke={cor} />}
            tamanho={24}
            onPress={onMaisAcoes}
          />
        ) : null}
      </View>
      {(prazo || volta || janela) && !compacto ? (
        <View style={tailwind.style('flex-row flex-wrap gap-1.5 px-4 pt-2')}>
          {prazo ? <Etiqueta tom="vermelho" texto={prazo} /> : null}
          {volta ? <Etiqueta tom="ardosia" texto={volta} /> : null}
          {janela ? (
            <Etiqueta
              tom={janela.aberta ? 'ardosia' : 'ambar'}
              texto={textoDaJanela(janela, agora)}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
};
