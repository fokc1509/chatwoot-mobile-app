import { NavigationContainerRefContext } from '@react-navigation/native';
import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'react-redux';

import { Sheet, type SheetRef } from '@/components-next/common/sheet/Sheet';
import { useAppDispatch, useAppSelector } from '@/hooks';
import i18n from '@/i18n';
import type { AttendanceFlowApi } from '@/screens/chat-screen/components/attendance/AttendanceFlowHost';
import type { RootState } from '@/store';
import { interfaceKey } from '@/store/arqos-interface/arqosInterfaceSelectors';
import { conversationActions } from '@/store/conversation/conversationActions';
import { leadReload } from '@/store/lead/leadReload';
import { selectLeadByDisplayId } from '@/store/lead/leadSelectors';
import { useTailwind } from '@/theme/useTailwind';
import { showToast } from '@/utils/toastUtils';

import { acoesDoLead, type AcaoId } from '../viewModel/leadAcoes';

const LINHA = 52;
/** Grabber, title and the space below the rows. */
const MOLDURA = 96;
/** Above this part of the screen the rows scroll. */
const ALTURA_MAXIMA = 0.9;

/** An opening of the sheet, by the screen of a lead. */
interface Pedido {
  displayId: number;
  /** The one of that screen, which goes back to the list when the action takes the lead. */
  fluxo: AttendanceFlowApi;
  escolha: AcaoId | null;
}

export interface LeadAcoesApi {
  open: (displayId: number, fluxo: AttendanceFlowApi) => void;
  /** Closes it without doing what was tapped. */
  close: () => void;
}

const LeadAcoesContext = createContext<LeadAcoesApi | null>(null);

export const useLeadAcoes = (): LeadAcoesApi => {
  const api = useContext(LeadAcoesContext);
  if (!api) throw new Error('useLeadAcoes must be used inside LeadAcoesProvider');
  return api;
};

/** Tells whether the lead screen in sight, if any, is of another lead. */
const useOutroNaTela = () => {
  const navigation = useContext(NavigationContainerRefContext);
  return (displayId: number): boolean => {
    const rotas = navigation?.getRootState()?.routes ?? [];
    const conversa = rotas.filter(({ name }) => name === 'ChatScreen').pop();
    const params = conversa?.params as { conversationId?: number | string } | undefined;
    return !!conversa && Number(params?.conversationId) !== displayId;
  };
};

/** Reopens a parked lead. The request may fail without a word: the list says whether it reopened. */
const useReabrir = (displayId: number) => {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const outroNaTela = useOutroNaTela();
  const [emCurso, setEmCurso] = useState<string[]>([]);
  // Synchronous, so a second tap before the redraw does not send again.
  const emCursoRef = useRef<string[]>([]);
  const mudar = (chaves: string[]) => {
    emCursoRef.current = chaves;
    setEmCurso(chaves);
  };
  // In another account the same number is another lead.
  const chave = `${useAppSelector(interfaceKey)}|${displayId}`;

  const reabrir = async () => {
    if (emCursoRef.current.includes(chave)) return;
    mudar([...emCursoRef.current, chave]);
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
    mudar(emCursoRef.current.filter(outra => outra !== chave));

    const lead = naLista();
    // Out of the list, the screen tells it. Over another lead, the notice would seem to be of that one.
    if (!lead || !mesmoDono() || outroNaTela(displayId)) return;
    const avisoKey = lead.parado_em === 'adiados' ? 'NAO_REABRIU' : 'REABERTO';
    showToast({ message: i18n.t(`ARQOS_LEADS.AVISO.${avisoKey}`) });
  };

  return { reabrir, reabrindo: emCurso.includes(chave) };
};

interface FolhaProps {
  pedido: Pedido;
  /** The opening that still counts; null once it is over. */
  valendo: RefObject<Pedido | null>;
  folha: RefObject<SheetRef | null>;
  abrirLembrete: (displayId: number) => void;
}

const Folha = ({ pedido, valendo, folha, abrirLembrete }: FolhaProps) => {
  const tailwind = useTailwind();
  const { bottom } = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const { displayId } = pedido;
  const { reabrir, reabrindo } = useReabrir(displayId);

  const daLista = useAppSelector(state => selectLeadByDisplayId(state, displayId));
  // Out of the list, the rows stay while the sheet closes.
  const ultimo = useRef(daLista);
  if (daLista) ultimo.current = daLista;
  const lead = ultimo.current?.display_id === displayId ? ultimo.current : undefined;

  useEffect(() => {
    folha.current?.present();
  }, [pedido, folha]);

  // iOS shows one native modal at a time: the action waits for the sheet to be gone.
  const escolher = (id: AcaoId) => {
    if (!valendo.current) return;
    valendo.current.escolha = id;
    folha.current?.dismiss();
  };
  // iOS does not close a sheet that is still rising, which already takes touches.
  const aoAparecer = () => {
    if (!valendo.current || valendo.current.escolha) folha.current?.dismiss();
  };
  const aoFechar = () => {
    const feito = valendo.current;
    valendo.current = null;
    if (!feito?.escolha) return;
    if (feito.escolha === 'reabrir') reabrir();
    else if (feito.escolha === 'lembrar') abrirLembrete(feito.displayId);
    else feito.fluxo.open(feito.escolha, { conversationId: feito.displayId });
  };

  const acoes = lead ? acoesDoLead(lead) : [];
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
};

interface LeadAcoesProviderProps {
  abrirLembrete: (displayId: number) => void;
  children: React.ReactNode;
}

/**
 * "Mais ações": everything that may be done with the lead. Mounted once around the navigator, by
 * `LembreteProvider`: iOS leaves on the screen a sheet whose component goes away, and refuses to
 * close one that is still rising, so it has to outlive the screen that opened it.
 */
export const LeadAcoesProvider = ({ abrirLembrete, children }: LeadAcoesProviderProps) => {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const valendo = useRef<Pedido | null>(null);
  const folha = useRef<SheetRef>(null);
  const api = useMemo<LeadAcoesApi>(
    () => ({
      open: (displayId, fluxo) => {
        valendo.current = { displayId, fluxo, escolha: null };
        setPedido(valendo.current);
      },
      close: () => {
        if (!valendo.current) return;
        valendo.current = null;
        folha.current?.dismiss();
      },
    }),
    [],
  );

  return (
    <LeadAcoesContext.Provider value={api}>
      {children}
      {pedido ? <Folha {...{ pedido, valendo, folha, abrirLembrete }} /> : null}
    </LeadAcoesContext.Provider>
  );
};
