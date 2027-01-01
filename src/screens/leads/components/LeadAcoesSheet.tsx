import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'react-redux';

import { Sheet, type SheetRef } from '@/components-next/common/sheet/Sheet';
import { useAppDispatch } from '@/hooks';
import i18n from '@/i18n';
import { useAttendanceFlow } from '@/screens/chat-screen/components/attendance/AttendanceFlowHost';
import type { RootState } from '@/store';
import { interfaceKey } from '@/store/arqos-interface/arqosInterfaceSelectors';
import { conversationActions } from '@/store/conversation/conversationActions';
import { leadReload } from '@/store/lead/leadReload';
import { selectLeadByDisplayId } from '@/store/lead/leadSelectors';
import type { Lead } from '@/store/lead/leadTypes';
import { useTailwind } from '@/theme/useTailwind';
import { showToast } from '@/utils/toastUtils';

import { acoesDoLead, type AcaoId } from '../viewModel/leadAcoes';
import { useLembrete } from './LembreteHost';

const LINHA = 52;
/** Grabber, title and the space below the rows. */
const MOLDURA = 96;
/** Above this part of the screen the rows scroll. */
const ALTURA_MAXIMA = 0.9;

/** Reopens a parked lead. The request may fail without a word: the list says whether it reopened. */
const useReabrir = (displayId: number) => {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const [reabrindo, setReabrindo] = useState(false);
  // Synchronous, so a second tap before the redraw does not send again.
  const emCurso = useRef(false);

  const reabrir = async () => {
    if (emCurso.current) return;
    emCurso.current = true;
    setReabrindo(true);
    const dono = interfaceKey(store.getState());
    const mesmoDono = () => interfaceKey(store.getState()) === dono;
    const naLista = () => selectLeadByDisplayId(store.getState(), displayId);

    await dispatch(
      conversationActions.toggleConversationStatus({
        conversationId: displayId,
        payload: { status: 'open', snoozed_until: null },
      }),
    );
    if (mesmoDono()) await leadReload.reloadUntil(() => naLista()?.parado_em !== 'adiados');
    emCurso.current = false;
    setReabrindo(false);

    const lead = naLista();
    // In another account the number is of another lead. Out of the list, the screen tells it.
    if (!lead || !mesmoDono()) return;
    const avisoKey = lead.parado_em === 'adiados' ? 'NAO_REABRIU' : 'REABERTO';
    showToast({ message: i18n.t(`ARQOS_LEADS.AVISO.${avisoKey}`) });
  };

  return { reabrir, reabrindo };
};

/** "Mais ações": everything that may be done with the lead. */
export const LeadAcoesSheet = forwardRef<SheetRef, { lead: Lead }>(({ lead }, ref) => {
  const tailwind = useTailwind();
  const { bottom } = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const fluxo = useAttendanceFlow();
  const lembrete = useLembrete();
  const { display_id: displayId } = lead;
  const { reabrir, reabrindo } = useReabrir(displayId);

  const folha = useRef<SheetRef>(null);
  useImperativeHandle(ref, () => ({
    present: index => folha.current?.present(index),
    dismiss: () => folha.current?.dismiss(),
    resize: index => folha.current?.resize(index),
  }));

  // iOS shows one native modal at a time: the action waits for the sheet to be gone.
  const escolha = useRef<AcaoId | null>(null);
  const escolher = (id: AcaoId) => {
    escolha.current = id;
    folha.current?.dismiss();
  };
  // iOS does not close a sheet that is still rising, which already takes touches.
  const aoAparecer = () => {
    if (escolha.current) folha.current?.dismiss();
  };
  const aoAbrir = () => {
    escolha.current = null;
  };
  const aoFechar = () => {
    const id = escolha.current;
    escolha.current = null;
    if (!id) return;
    if (id === 'reabrir') reabrir();
    else if (id === 'lembrar') lembrete.open(displayId);
    else fluxo.open(id, { conversationId: displayId });
  };

  const acoes = acoesDoLead(lead);
  const altura = MOLDURA + bottom + acoes.length * LINHA * Math.max(1, fontScale);
  const rola = altura > height * ALTURA_MAXIMA;

  const conteudo = (
    <>
      <Text
        accessibilityRole="header"
        style={tailwind.style(
          'pt-1 pb-2 text-[19px] leading-[25px] font-inter-semibold-20 text-slate-950',
        )}>
        {i18n.t('ARQOS_LEADS.PAINEL.MAIS_ACOES')}
      </Text>
      {acoes.map(({ id, rotuloKey, perigo }) => {
        const desligada = id === 'reabrir' && reabrindo;
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityState={{ disabled: desligada }}
            disabled={desligada}
            onPress={() => escolher(id)}
            style={tailwind.style(
              'min-h-[52px] justify-center py-2 border-b border-slate-300',
              desligada && 'opacity-40',
            )}>
            <Text
              style={tailwind.style(
                'text-[17px] leading-[22px] font-inter-medium-24',
                perigo ? 'text-ruby-900' : 'text-slate-950',
              )}>
              {i18n.t(rotuloKey)}
            </Text>
          </Pressable>
        );
      })}
    </>
  );

  return (
    <Sheet
      ref={folha}
      {...(rola ? { detents: [ALTURA_MAXIMA], scrollable: true } : { autoSize: true })}
      onWillPresent={aoAbrir}
      onPresent={aoAparecer}
      onDismiss={aoFechar}>
      {rola ? (
        <ScrollView contentContainerStyle={tailwind.style('px-4', `pb-[${24 + bottom}px]`)}>
          {conteudo}
        </ScrollView>
      ) : (
        <View style={tailwind.style('px-4 pb-6')}>{conteudo}</View>
      )}
    </Sheet>
  );
});

LeadAcoesSheet.displayName = 'LeadAcoesSheet';
