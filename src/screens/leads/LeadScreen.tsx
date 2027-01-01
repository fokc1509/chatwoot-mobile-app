import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatRefsProvider, ChatWindowProvider, useChatWindowContext } from '@/context';
import { useAppDispatch, useAppSelector } from '@/hooks';
import i18n from '@/i18n';
import type { TabBarExcludedScreenParamList } from '@/navigation/tabs/AppTabs';
import { ChatWindow } from '@/screens/chat-screen/ChatWindow';
import { ApprovalBanner } from '@/screens/chat-screen/components/attendance/ApprovalBanner';
import {
  AttendanceFlowScope,
  useAttendanceFlow,
  type AttendanceFlowApi,
} from '@/screens/chat-screen/components/attendance/AttendanceFlowHost';
import type { AttendanceFlow } from '@/screens/chat-screen/components/attendance/attendanceFlowViewModel';
import {
  useConversationFetch,
  useConversationSetup,
} from '@/screens/chat-screen/useConversationSetup';
import { isCommercialInbox } from '@/store/attendance/attendanceRules';
import { selectUserId } from '@/store/auth/authSelectors';
import { togglePrivateMessage } from '@/store/conversation/sendMessageSlice';
import { selectInboxById } from '@/store/inbox/inboxSelectors';
import { leadReload } from '@/store/lead/leadReload';
import { selectLeadByDisplayId } from '@/store/lead/leadSelectors';
import type { Lead } from '@/store/lead/leadTypes';
import { refreshHeldConversation } from '@/store/lead/refreshHeldConversation';
import {
  selectTemplateAccess,
  shouldShowTemplateButton,
} from '@/store/meta-template/metaTemplateSelectors';
import { notificationActions } from '@/store/notification/notificationAction';
import { useTailwind } from '@/theme/useTailwind';
import type { Conversation } from '@/types/Conversation';
import type { PrimaryActorType } from '@/types/Notification';
import { useSideTabBarLayout } from '@/utils';
import { showToast } from '@/utils/toastUtils';

import { EtapaFaixa } from './components/EtapaFaixa';
import { useLeadAcoes } from './components/LeadAcoesSheet';
import { LeadFicha } from './components/LeadFicha';
import { LeadHeader } from './components/LeadHeader';
import { LeadResumoIA } from './components/LeadResumoIA';
import { LeadTabs, type AbaDoLead } from './components/LeadTabs';
import { useContatoDaConversa } from './useContatoDaConversa';
import { useRelogio } from './useRelogio';
import { useSairDoLead } from './useSairDoLead';
import { janelaDeResposta } from './viewModel/janela';
import { proximaAcao } from './viewModel/proximaAcao';

type Params = TabBarExcludedScreenParamList['ChatScreen'];

const SAIU = 'ARQOS_LEADS.AVISO.SAIU_DA_CARTEIRA';

/** The flows that, once accepted, take the lead out of the broker's hands. */
const TIRAM_O_LEAD: AttendanceFlow[] = ['ia', 'discard'];

/**
 * The flows opened from this screen, by its actions or by a button of a message. The ones that take
 * the lead go back to the list. `tirando`: one of them is being sent, so a lead that leaves now may
 * be leaving because of it.
 */
const useFluxoDoLead = (sair: () => void) => {
  const { open } = useAttendanceFlow();
  const [tirando, setTirando] = useState(false);
  const fluxo = useMemo<AttendanceFlowApi>(
    () => ({
      open: (flow, ctx) =>
        open(
          flow,
          TIRAM_O_LEAD.includes(flow)
            ? {
                ...ctx,
                onSending: setTirando,
                onDone: ({ pedido }) => {
                  if (!pedido) sair();
                },
              }
            : ctx,
        ),
    }),
    [open, sair],
  );
  return { fluxo, tirando };
};

const Carregando = () => {
  const tailwind = useTailwind();
  return (
    <View style={tailwind.style('flex-1 items-center justify-center')}>
      <ActivityIndicator
        accessible
        accessibilityLabel={i18n.t('ARQOS_LEADS.PAINEL.CARREGANDO')}
        color={tailwind.color('text-slate-900')}
      />
    </View>
  );
};

const NaoAbriu = ({ onTentar, onVoltar }: { onTentar: () => void; onVoltar: () => void }) => {
  const tailwind = useTailwind();
  const texto = 'text-[15px] leading-[20px]';
  return (
    <View style={tailwind.style('flex-1 items-center gap-4 px-4 pt-16')}>
      <Text
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={tailwind.style(texto, 'text-center font-inter-normal-20 text-slate-950')}>
        {i18n.t('ARQOS_LEADS.PAINEL.NAO_ABRIU')}
      </Text>
      {[
        { rotuloKey: 'ARQOS_LEADS.ERRO.TENTAR_DE_NOVO', onPress: onTentar },
        { rotuloKey: 'ARQOS_LEADS.PAINEL.VOLTAR', onPress: onVoltar },
      ].map(({ rotuloKey, onPress }) => (
        <Pressable
          key={rotuloKey}
          accessibilityRole="button"
          onPress={onPress}
          style={tailwind.style(
            'min-h-[44px] justify-center px-4 rounded-[11px] border border-slate-400',
          )}>
          <Text style={tailwind.style(texto, 'font-inter-580-24 text-slate-950')}>
            {i18n.t(rotuloKey)}
          </Text>
        </Pressable>
      ))}
    </View>
  );
};

interface LeadAtivoProps {
  lead: Lead;
  conversa: Conversation;
  agora: number;
  teclado: boolean;
}

/** The lead with its conversation loaded: stage, tabs, next action and the chat itself. */
const LeadAtivo = ({ lead, conversa, agora, teclado }: LeadAtivoProps) => {
  const tailwind = useTailwind();
  const { bottom } = useSafeAreaInsets();
  const dispatch = useAppDispatch();
  const navigation = useNavigation<NativeStackNavigationProp<TabBarExcludedScreenParamList>>();
  const fluxo = useAttendanceFlow();
  const { textInputRef } = useChatWindowContext();
  const { id: conversationId, inboxId, canReply } = conversa;
  const inbox = useAppSelector(state => selectInboxById(state, inboxId));
  const acessoAosTemplates = useAppSelector(selectTemplateAccess(inboxId));
  const [aba, setAba] = useState<AbaDoLead>('conversa');
  const [pedidosDeFoco, setPedidosDeFoco] = useState(0);

  useConversationSetup(conversationId);

  // `canReply` does not change by itself: when the window ends by the clock, only the conversation
  // asked for again closes the reply box. Not repeated if the server still says it may reply.
  const aberta = janelaDeResposta(conversa, inbox, agora)?.aberta;
  const estavaAberta = useRef(aberta);
  useEffect(() => {
    if (estavaAberta.current && aberta === false && canReply) {
      dispatch(refreshHeldConversation(conversationId));
    }
    estavaAberta.current = aberta;
  }, [aberta, canReply, conversationId, dispatch]);

  // Only after the tab is drawn: a hidden field does not take the focus.
  useEffect(() => {
    if (!pedidosDeFoco) return;
    const quadro = requestAnimationFrame(() => {
      (textInputRef as React.RefObject<{ focus?: () => void } | null>).current?.focus?.();
    });
    return () => cancelAnimationFrame(quadro);
  }, [pedidosDeFoco, textInputRef]);

  // The clock, the list and the keyboard redraw this screen; the messages have nothing to do with it.
  const chat = useMemo(() => <ChatWindow conversationId={conversationId} />, [conversationId]);

  const { rotuloKey, flow } = proximaAcao(lead, agora);
  const agir = () => {
    if (flow) {
      fluxo.open(flow, { conversationId });
      return;
    }
    setAba('conversa');
    // An inbox with no window goes by what the server says.
    if (janelaDeResposta(conversa, inbox, Date.now())?.aberta ?? canReply) {
      dispatch(togglePrivateMessage(false));
      setPedidosDeFoco(total => total + 1);
    } else if (shouldShowTemplateButton(inbox, acessoAosTemplates, false)) {
      navigation.navigate('MetaTemplatePicker', { conversationId, inboxId });
    } else {
      showToast({ message: i18n.t('ARQOS_LEADS.AVISO.JANELA_FECHADA') });
    }
  };

  return (
    <>
      {teclado ? null : (
        <View style={tailwind.style('gap-3 px-4 pt-3 pb-3 border-b border-slate-300')}>
          <EtapaFaixa etapa={lead.etapa} negociacao={lead.negociacao} />
          <View style={tailwind.style('flex-row flex-wrap items-center justify-between gap-2')}>
            <LeadTabs aba={aba} onTrocar={setAba} />
            <Pressable
              accessibilityRole="button"
              onPress={agir}
              style={tailwind.style(
                'min-h-[44px] justify-center px-4 rounded-[11px]',
                tailwind.isDark ? 'bg-blue-500' : 'bg-blue-900',
              )}>
              <Text
                style={tailwind.style('text-[15px] leading-[20px] font-inter-580-24 text-white')}>
                {i18n.t(rotuloKey)}
              </Text>
            </Pressable>
          </View>
        </View>
      )}
      {/* Both stay mounted: the reply box loses its attachments when it leaves. */}
      <View style={tailwind.style(aba === 'conversa' ? 'flex-1' : 'hidden')}>
        {isCommercialInbox(inbox) ? (
          <View style={tailwind.style(teclado && 'hidden')}>
            <ApprovalBanner conversationId={conversationId} />
          </View>
        ) : null}
        {chat}
      </View>
      <ScrollView
        style={tailwind.style(aba === 'ficha' ? 'flex-1' : 'hidden')}
        contentContainerStyle={{ paddingBottom: bottom }}>
        <LeadFicha lead={lead} conversa={conversa} agora={agora} aberta={aba === 'ficha'} />
      </ScrollView>
    </>
  );
};

interface LeadAbertoProps {
  lead: Lead;
  params: Params;
  agora: number;
  /** An action that takes the lead is being sent. */
  tirando: boolean;
  sair: (aviso?: string) => void;
}

/** Mounted only for a lead that may be opened: the server refuses the conversation of the others. */
const LeadAberto = ({ lead, params, agora, tirando, sair }: LeadAbertoProps) => {
  const dispatch = useAppDispatch();
  const teclado = useKeyboardState(estado => estado.isVisible);
  const userId = useAppSelector(selectUserId);
  const { conversationId, messageId } = params;
  const { conversation, error, fetching, retry } = useConversationFetch(params);
  useContatoDaConversa(conversation);
  const [semAcordo, setSemAcordo] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  // The copy in memory may be old. Without one, it was asked for just above, and from then on the
  // error in the store, which is of any conversation, is of this one.
  const [pediu, setPediu] = useState(false);
  useEffect(() => {
    setPediu(true);
    dispatch(refreshHeldConversation(conversationId));
  }, [conversationId, dispatch]);

  const { assignee, assigneeType } = conversation?.meta ?? {};
  // The IA is also an assignee, with an id that may be the same as a broker's.
  const donoId = assigneeType === 'AgentBot' ? undefined : assignee?.id;
  // Only the broker's own conversation is shown, and a pending one only while the lead is offered.
  const parada =
    !!conversation &&
    (donoId !== userId || (conversation.status === 'pending' && !lead.em_corrida));
  const comOutro = donoId !== undefined && donoId !== userId;
  const passou = parada && (comOutro || lead.em_corrida);
  // The answer closes the screen without a notice; if it fails, the notice is given then.
  const esperaResposta = passou && tirando;
  const ativa = !!conversation && !parada;
  const ativaId = ativa ? conversationId : null;

  // The notice of the conversation arrives before the new list. With another broker the lead is gone;
  // otherwise the list says whether it is with the IA.
  const foiAtiva = useRef(false);
  useEffect(() => {
    setSemAcordo(false);
    if (ativa) foiAtiva.current = true;
    if (!parada) return;
    if (passou && foiAtiva.current) {
      if (esperaResposta) return;
      leadReload.reloadNow();
      sair(i18n.t(SAIU));
      return;
    }
    let valendo = true;
    const conferir = async () => {
      await leadReload.reloadNow();
      if (!valendo) return;
      // Still in the list: the copy of the conversation may be the one of the previous broker.
      await dispatch(refreshHeldConversation(conversationId));
      if (valendo) setSemAcordo(true);
    };
    conferir();
    return () => {
      valendo = false;
    };
  }, [ativa, parada, passou, esperaResposta, tentativa, conversationId, dispatch, sair]);

  // In background the socket misses what the lead wrote, and with it the new window. The list comes
  // first: the lead may have gone to the IA meanwhile.
  useEffect(() => {
    if (ativaId === null) return;
    let valendo = true;
    let emSegundoPlano = false;
    const atualizar = async () => {
      await leadReload.reloadNow();
      if (valendo) dispatch(refreshHeldConversation(ativaId));
    };
    const subscription = AppState.addEventListener('change', estado => {
      if (estado === 'background') emSegundoPlano = true;
      if (estado !== 'active' || !emSegundoPlano) return;
      emSegundoPlano = false;
      atualizar();
    });
    return () => {
      valendo = false;
      subscription.remove();
    };
  }, [ativaId, dispatch]);

  // The sheet is above this screen, which may go away or show another lead with it open.
  const fluxo = useAttendanceFlow();
  const { open: abrirFolha, close: fecharFolha } = useLeadAcoes();
  useFocusEffect(useCallback(() => (ativa ? fecharFolha : undefined), [ativa, fecharFolha]));

  const voltar = () => sair();
  const abrirAcoes = () => {
    Keyboard.dismiss();
    abrirFolha(conversationId, fluxo);
  };
  const falhou = semAcordo || (pediu && !conversation && !fetching && !!error);
  const tentar = () => (conversation ? setTentativa(atual => atual + 1) : retry());

  return (
    <>
      <LeadHeader
        lead={lead}
        conversa={ativa ? conversation : undefined}
        agora={agora}
        compacto={teclado && ativa}
        onVoltar={voltar}
        onMaisAcoes={abrirAcoes}
      />
      {ativa ? (
        <ChatWindowProvider conversationId={conversationId} messageId={messageId}>
          <LeadAtivo lead={lead} conversa={conversation} agora={agora} teclado={teclado} />
        </ChatWindowProvider>
      ) : falhou ? (
        <NaoAbriu onTentar={tentar} onVoltar={voltar} />
      ) : (
        <Carregando />
      )}
    </>
  );
};

/** With the IA: only the summary. */
const LeadComIA = ({ lead, params, agora, sair }: Omit<LeadAbertoProps, 'tirando'>) => {
  const tailwind = useTailwind();
  const dispatch = useAppDispatch();
  const { primaryActorId, primaryActorType } = params;

  // What opening the conversation would do for the push that led here.
  useEffect(() => {
    if (!primaryActorId || !primaryActorType) return;
    dispatch(
      notificationActions.markAsRead({
        primaryActorId,
        primaryActorType: primaryActorType as PrimaryActorType,
      }),
    );
  }, [primaryActorId, primaryActorType, dispatch]);

  return (
    <>
      <LeadHeader lead={lead} agora={agora} onVoltar={() => sair()} />
      <ScrollView style={tailwind.style('flex-1')}>
        <LeadResumoIA lead={lead} agora={agora} />
      </ScrollView>
    </>
  );
};

interface LeadScreenProps {
  route: { params: Params };
  situacao: 'lead' | 'saiu';
}

/** A lead of the broker. Mount it with a `key` of the user, the account and the conversation. */
export const LeadScreen = ({ route, situacao }: LeadScreenProps) => {
  const tailwind = useTailwind();
  const sideTabBar = useSideTabBarLayout();
  const agora = useRelogio();
  const sair = useSairDoLead();
  const { fluxo, tirando } = useFluxoDoLead(sair);
  const { params } = route;
  const daLista = useAppSelector(state => selectLeadByDisplayId(state, params.conversationId));
  // Out of the list, the name stays while the screen closes.
  const ultimo = useRef(daLista);
  if (daLista) ultimo.current = daLista;
  const lead = ultimo.current;

  const podeAbrir = lead?.pode_abrir;
  const podiaAbrir = useRef(podeAbrir);
  useEffect(() => {
    // While an action that takes it is being sent, its answer closes the screen without a notice; if
    // it fails, the notice is given then.
    if (situacao === 'saiu' && tirando) return;
    if (situacao === 'saiu') sair(i18n.t(SAIU));
    // To the IA with the conversation open: it is still the broker's, so there is nothing to warn.
    else if (podiaAbrir.current && !podeAbrir) sair();
    podiaAbrir.current = podeAbrir;
  }, [situacao, podeAbrir, tirando, sair]);

  if (!lead) return null;
  const Corpo = lead.pode_abrir ? LeadAberto : LeadComIA;
  return (
    <ChatRefsProvider>
      <SafeAreaView edges={['top', 'left', 'right']} style={tailwind.style('flex-1 bg-white')}>
        {sideTabBar ? <View style={{ height: sideTabBar.contentTopPadding }} /> : null}
        {situacao === 'saiu' ? (
          <LeadHeader lead={lead} agora={agora} onVoltar={() => sair()} />
        ) : (
          <AttendanceFlowScope value={fluxo}>
            <Corpo lead={lead} params={params} agora={agora} tirando={tirando} sair={sair} />
          </AttendanceFlowScope>
        )}
      </SafeAreaView>
    </ChatRefsProvider>
  );
};
