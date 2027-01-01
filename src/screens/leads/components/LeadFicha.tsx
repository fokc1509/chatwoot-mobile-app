import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAppDispatch, useAppSelector } from '@/hooks';
import i18n from '@/i18n';
import { interfaceKey } from '@/store/arqos-interface/arqosInterfaceSelectors';
import { selectAssignableAgents } from '@/store/assignable-agent/assignableAgentSelectors';
import {
  selectCurrentUserAccountId,
  selectUserId,
  selectUserName,
} from '@/store/auth/authSelectors';
import { selectContactById } from '@/store/contact/contactSelectors';
import { customAttributeActions } from '@/store/custom-attribute/customAttributeActions';
import {
  getContactCustomAttributes,
  selectAllCustomAttributes,
} from '@/store/custom-attribute/customAttributeSlice';
import type { Lead, Prazo } from '@/store/lead/leadTypes';
import { LembreteService, recusaDoLembrete } from '@/store/lead/lembreteService';
import { useTailwind } from '@/theme/useTailwind';
import type { Conversation } from '@/types/Conversation';
import { openURL } from '@/utils/urlUtils';

import { camposDoContato, etapasVividas, visitaDaFicha } from '../viewModel/leadFicha';
import { prazoDaFicha, quandoPorExtenso } from '../viewModel/leadTexto';
import { Etiqueta } from './Etiqueta';

const VALOR = 'text-[16px] leading-[22px] font-inter-normal-20';

interface SecaoProps {
  rotulo: string;
  valor?: string;
  /** Lines below the value; the empty ones are left out. */
  notas?: (string | null)[];
  children?: React.ReactNode;
}

const Secao = ({ rotulo, valor, notas = [], children }: SecaoProps) => {
  const tailwind = useTailwind();
  return (
    <View>
      <Text
        style={tailwind.style('text-[13px] leading-[18px] font-inter-medium-24 text-slate-900')}>
        {rotulo}
      </Text>
      {valor ? (
        <Text selectable style={tailwind.style(VALOR, 'pt-0.5 text-slate-950')}>
          {valor}
        </Text>
      ) : null}
      {notas.filter(Boolean).map(nota => (
        <Text
          key={nota}
          style={tailwind.style('text-[15px] leading-[20px] font-inter-normal-20 text-slate-900')}>
          {nota}
        </Text>
      ))}
      {children}
    </View>
  );
};

const LinkDaWeb = ({ url }: { url: string }) => {
  const tailwind = useTailwind();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => openURL({ URL: url })}
      style={tailwind.style('min-h-[44px] justify-center')}>
      <Text style={tailwind.style(VALOR, 'underline text-blue-900')}>{url}</Text>
    </Pressable>
  );
};

/** What the server goes by to tell the deadline. A message may change it without `atualizada_em`. */
const oQueMudaOPrazo = (lead: Lead): unknown[] => [
  lead.atualizada_em,
  lead.lembrete?.quando,
  lead.espera_desde,
  lead.ultima_fala?.em,
  lead.retomar?.devolve_em,
  lead.adiado_ate,
  lead.visita?.quando,
  lead.visita?.status,
  lead.pedido_pendente,
];

/** The deadline of the "Lembrar depois" sheet. Each reload of the list brings a new `lead`. */
const usePrazo = (lead: Lead, aberta: boolean) => {
  const accountId = useAppSelector(selectCurrentUserAccountId);
  // The same number is another lead in another account.
  const chave = `${useAppSelector(interfaceKey)}|${lead.display_id}`;
  const [resposta, setResposta] = useState<{
    chave: string;
    prazo: Prazo | null;
    recebidaEm: number;
  } | null>(null);
  /** The last request: the answer to any other is ignored. */
  const consultaRef = useRef<{ sobre: string; falhou: boolean } | null>(null);

  useEffect(() => {
    if (!aberta || !accountId) {
      consultaRef.current = null;
      return;
    }
    const sobre = JSON.stringify([chave, accountId, ...oQueMudaOPrazo(lead)]);
    const ultima = consultaRef.current;
    if (ultima?.sobre === sobre && !ultima.falhou) return;
    const consulta = { sobre, falhou: false };
    consultaRef.current = consulta;
    const guardar = (prazo: Prazo | null) => {
      if (consultaRef.current === consulta) setResposta({ chave, prazo, recebidaEm: Date.now() });
    };
    LembreteService.get(lead.display_id, accountId).then(
      ({ prazo }) => guardar(prazo),
      // Refused, as in the first contact of the race, or with no answer: no line.
      erro => {
        // With no answer, the next reload of the list asks again.
        consulta.falhou = !recusaDoLembrete(erro);
        guardar(null);
      },
    );
  }, [aberta, lead, chave, accountId]);

  return resposta?.chave === chave ? resposta : null;
};

/** The contact as last seen: `useContatoDaConversa` stores the one of the reloaded conversation. */
const useContato = ({ meta: { sender } }: Conversation) =>
  useAppSelector(state => selectContactById(state, sender?.id)) ?? sender;

/** The attributes of the account. Opened by a push, no other screen has asked for them. */
const useDefinicoes = (aberta: boolean) => {
  const dispatch = useAppDispatch();
  const semNenhuma = useAppSelector(state => selectAllCustomAttributes(state).length === 0);
  useEffect(() => {
    if (aberta && semNenhuma) dispatch(customAttributeActions.index());
  }, [aberta, semNenhuma, dispatch]);
  return useAppSelector(getContactCustomAttributes);
};

interface LeadFichaProps {
  lead: Lead;
  conversa: Conversation;
  agora: number;
  /** Hidden, it stays mounted and does not ask for the deadline. */
  aberta: boolean;
}

export const LeadFicha = ({ lead, conversa, agora, aberta }: LeadFichaProps) => {
  const tailwind = useTailwind();
  const resposta = usePrazo(lead, aberta);
  const contato = useContato(conversa);
  const definicoes = useDefinicoes(aberta);
  const userId = useAppSelector(selectUserId);
  const userName = useAppSelector(selectUserName);
  const daCaixa = useAppSelector(selectAssignableAgents)[conversa.inboxId];
  const agentes = useMemo(
    () => [...(daCaixa ?? []), ...(userId ? [{ id: userId, name: userName }] : [])],
    [daCaixa, userId, userName],
  );

  // With a request at the supervision, it decides. The clock here may be behind the answer.
  const prazo =
    resposta && !lead.pedido_pendente
      ? prazoDaFicha(resposta.prazo, Math.max(agora, resposta.recebidaEm))
      : null;
  const visita = visitaDaFicha(lead, conversa, agentes, agora);
  const lembrete = lead.lembrete && quandoPorExtenso(lead.lembrete.quando, agora);
  const campos = camposDoContato(contato, definicoes);
  const etapas = etapasVividas(conversa.labels);

  return (
    <View style={tailwind.style('gap-[18px] p-4')}>
      {prazo?.urgente ? (
        <View style={tailwind.style('items-start')}>
          <Etiqueta tom="vermelho" texto={prazo.texto} />
        </View>
      ) : prazo ? (
        <Text style={tailwind.style(VALOR, 'text-slate-950')}>{prazo.texto}</Text>
      ) : null}
      {visita ? (
        <Secao
          rotulo={i18n.t('ARQOS_LEADS.FICHA.VISITA')}
          valor={visita.quando}
          notas={[
            visita.situacao,
            visita.semConfirmacao ? i18n.t('ARQOS_LEADS.FICHA.CONFIRMACAO_NAO_ENVIADA') : null,
          ]}
        />
      ) : null}
      {lembrete ? (
        <Secao
          rotulo={i18n.t('ARQOS_LEADS.MOTIVO.LEMBRETE')}
          valor={lembrete}
          notas={[lead.lembrete!.nota]}
        />
      ) : null}
      {campos.map(({ rotulo, valor, url }, posicao) =>
        url ? (
          <Secao key={posicao} rotulo={rotulo}>
            <LinkDaWeb url={url} />
          </Secao>
        ) : (
          <Secao key={posicao} rotulo={rotulo} valor={valor} />
        ),
      )}
      {etapas.length ? (
        <Secao rotulo={i18n.t('ARQOS_LEADS.FICHA.ETAPAS')}>
          <View accessibilityRole="list" style={tailwind.style('flex-row flex-wrap gap-1.5 pt-1')}>
            {etapas.map(etapa => (
              <Etiqueta key={etapa} tom="ardosia" texto={etapa} />
            ))}
          </View>
        </Secao>
      ) : null}
    </View>
  );
};
