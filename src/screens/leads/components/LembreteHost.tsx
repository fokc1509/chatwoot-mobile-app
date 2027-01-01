import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Keyboard, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { useStore } from 'react-redux';

import i18n from '@/i18n';
import { useAoMudarDeTela, useAvisoDoLead } from '@/navigation/useOutroNaTela';
import { useAttendanceFlow } from '@/screens/chat-screen/components/attendance/AttendanceFlowHost';
import { AttendanceModalShell } from '@/screens/chat-screen/components/attendance/ConfirmModal';
import type { RootState } from '@/store';
import { interfaceKey } from '@/store/arqos-interface/arqosInterfaceSelectors';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import { leadReload } from '@/store/lead/leadReload';
import { selectLeadByDisplayId } from '@/store/lead/leadSelectors';
import {
  LembreteService,
  recusaDoLembrete,
  type LembreteResponse,
} from '@/store/lead/lembreteService';
import { useTailwind } from '@/theme/useTailwind';
import { showToast } from '@/utils/toastUtils';

import {
  amanhaCedo,
  dataLivre,
  depoisDoPrazo,
  limites,
  opcoesDeLembrete,
  quadroDoPrazo,
  type OpcaoDeLembrete,
  type QuadroDoPrazo,
} from '../viewModel/lembrete';
import { prazoVencido, quandoPorExtenso } from '../viewModel/leadTexto';
import { TONES } from '../viewModel/leadTones';
import { LeadAcoesProvider } from './LeadAcoesSheet';

const NOTA_MAX = 300;

/**
 * UTC-3, always (the sign is inverted in these names). Not America/Sao_Paulo: a phone with an old
 * zone table still has its DST, and the picker would disagree with the texts (`utils/saoPaulo`).
 */
const FUSO = 'Etc/GMT+3';

/** Longest wait for the sheet to finish closing (its fade takes well under this). */
const FADE_TIMEOUT_MS = 1000;
/** From when a sheet that has not appeared counts as refused by iOS, and not as slow. */
const REFUSED_AFTER_MS = 3000;

/** An opening of the sheet. It belongs to one user, in one account of one server. */
interface Pedido {
  id: number;
  displayId: number;
  /** `interfaceKey` of that user and account. */
  dono: string;
  accountId: number;
  abertoEm: number;
  apareceu: boolean;
  enviando: boolean;
  /** Closed while it sent, because another lead came to the screen: the answer is still told. */
  largado: boolean;
  /** Of the lead, for that notice. */
  nome?: string | null;
}

type Escolha = OpcaoDeLembrete | 'ESCOLHER';

interface Sessao extends LembreteResponse {
  pedidoId: number;
  /** Asked to close, which on iOS waits for it to have appeared. */
  fechada: boolean;
  apareceu: boolean;
  /** Device time of the opening or of the server's answer: what the texts and limits count from. */
  agora: number;
  escolha: Escolha | null;
  /** As it came from the picker, which may be out of the limits. */
  escolhida: Date | null;
  nota: string;
  enviando: boolean;
  erro: string | null;
}

const novaSessao = (pedidoId: number): Sessao => ({
  pedidoId,
  fechada: false,
  apareceu: false,
  agora: Date.now(),
  prazo: null,
  lembrete: null,
  escolha: null,
  escolhida: null,
  nota: '',
  enviando: false,
  erro: null,
});

export interface LembreteApi {
  /** Opens the sheet; nothing is saved until the broker confirms. */
  open: (displayId: number) => void;
}

const LembreteContext = createContext<LembreteApi | null>(null);

export const useLembrete = (): LembreteApi => {
  const api = useContext(LembreteContext);
  if (!api) throw new Error('useLembrete must be used inside LembreteProvider');
  return api;
};

const Quadro = ({ titulo, texto, tom }: QuadroDoPrazo) => {
  const tailwind = useTailwind();
  const { fundo, borda, texto: cor } = TONES[tom];
  return (
    <View style={tailwind.style('px-3 py-2 gap-1 rounded-[12px] border', fundo, borda)}>
      {titulo ? (
        <Text style={tailwind.style('text-sm font-inter-medium-24', cor)}>{titulo}</Text>
      ) : null}
      <Text style={tailwind.style('text-sm', cor)}>{texto}</Text>
    </View>
  );
};

interface OpcaoProps {
  rotulo: string;
  quando: string | null;
  passaDoPrazo: boolean;
  marcada: boolean;
  disabled: boolean;
  onPress: () => void;
}

const Opcao = ({ rotulo, quando, passaDoPrazo, marcada, disabled, onPress }: OpcaoProps) => {
  const tailwind = useTailwind();
  const { fundo, texto } = TONES.ambar;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: marcada, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) =>
        tailwind.style('min-h-[44px] py-2 flex-row items-center gap-3', pressed ? 'opacity-70' : '')
      }>
      <View
        style={tailwind.style(
          'h-5 w-5 rounded-full border-2 items-center justify-center',
          marcada ? 'border-blue-800' : 'border-gray-700',
        )}>
        {marcada ? <View style={tailwind.style('h-2.5 w-2.5 rounded-full bg-blue-800')} /> : null}
      </View>
      <View style={tailwind.style('flex-1 flex-row flex-wrap items-center gap-x-2 gap-y-1')}>
        <Text style={tailwind.style('text-sm font-inter-medium-24 text-gray-950')}>{rotulo}</Text>
        {quando ? <Text style={tailwind.style('text-sm text-gray-900')}>{quando}</Text> : null}
        {passaDoPrazo ? (
          <Text style={tailwind.style('px-2 py-0.5 text-xs rounded-[6px]', fundo, texto)}>
            {i18n.t('ARQOS_LEADS.LEMBRAR.DEPOIS_DO_PRAZO')}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
};

interface LinkProps {
  role: 'button' | 'link';
  texto: string;
  disabled: boolean;
  onPress: () => void;
}

const Link = ({ role, texto, disabled, onPress }: LinkProps) => {
  const tailwind = useTailwind();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={tailwind.style('min-h-[44px] justify-center', disabled ? 'opacity-50' : '')}>
      <Text style={tailwind.style('text-sm font-inter-medium-24 text-blue-900 underline')}>
        {texto}
      </Text>
    </Pressable>
  );
};

/** "Lembrar depois" (port of the web's LembrarDepoisDialog.vue), mounted once around the navigator. */
export const LembreteProvider = ({ children }: { children: React.ReactNode }) => {
  const tailwind = useTailwind();
  const { open: abrirFluxo } = useAttendanceFlow();
  const store = useStore<RootState>();
  // Kept after closing, so the sheet does not change while it fades out.
  const [sessao, setSessao] = useState<Sessao>(() => ({
    ...novaSessao(0),
    fechada: true,
    apareceu: true,
  }));
  /** The opening in progress: an answer to any other one is ignored. */
  const pedidoRef = useRef<Pedido | null>(null);
  /** The last opening, also after it closes: its modal may still be appearing. */
  const ultimoRef = useRef<Pedido | null>(null);
  /** iOS: the opening whose "Manter lead" waits for the sheet to finish closing. */
  const [manterDepois, setManterDepois] = useState<Pedido | null>(null);

  const muda = useCallback(
    (parte: Partial<Sessao>) => setSessao(atual => ({ ...atual, ...parte })),
    [],
  );

  const fechar = useCallback(() => {
    pedidoRef.current = null;
    muda({ fechada: true });
    // The sheet may close by itself, under the picker.
    if (Platform.OS === 'android') {
      for (const mode of ['date', 'time'] as const) {
        DateTimePickerAndroid.dismiss(mode).catch(() => {});
      }
    }
  }, [muda]);

  // iOS refuses to dismiss a modal that is still appearing, and never tries again: the sheet would
  // stay with dead buttons. A refusal or an account change may come that early.
  const visible = !sessao.fechada || (Platform.OS === 'ios' && !sessao.apareceu);
  const aoAparecer = () => {
    const ultimo = ultimoRef.current;
    // Of a modal already replaced.
    if (ultimo?.id !== sessao.pedidoId) return;
    ultimo.apareceu = true;
    muda({ apareceu: true });
  };
  const esperaAparecer = sessao.fechada && visible;
  useEffect(() => {
    if (!esperaAparecer) return undefined;
    const timer = setTimeout(() => muda({ apareceu: true }), REFUSED_AFTER_MS);
    return () => clearTimeout(timer);
  }, [esperaAparecer, muda]);

  // A push link may change the account with the sheet open, and the same number is another lead
  // there. The store tells it at once, before a tap or an answer can find the sheet.
  const aindaDoDono = useCallback(
    ({ dono }: Pedido) => interfaceKey(store.getState()) === dono,
    [store],
  );
  useEffect(
    () =>
      store.subscribe(() => {
        if (pedidoRef.current && !aindaDoDono(pedidoRef.current)) fechar();
      }),
    [store, aindaDoDono, fechar],
  );

  const consultar = useCallback(
    async (pedido: Pedido) => {
      try {
        const { prazo, lembrete } = await LembreteService.get(pedido.displayId, pedido.accountId);
        if (pedidoRef.current !== pedido) return;
        setSessao(atual => ({
          ...atual,
          agora: Date.now(),
          prazo,
          lembrete,
          nota: atual.nota || lembrete?.nota || '',
        }));
      } catch (error) {
        // While it sends, the answer to that is the one to tell.
        if (pedidoRef.current !== pedido || pedido.enviando) return;
        // Without an answer the sheet goes on without the frame. Refused, there is nothing to set.
        const recusa = recusaDoLembrete(error);
        if (!recusa?.code) return;
        fechar();
        showToast({ message: recusa.frase ?? i18n.t('ATTENDANCE.ERROR') });
      }
    },
    [fechar],
  );

  const open = useCallback<LembreteApi['open']>(
    displayId => {
      const ultimo = ultimoRef.current;
      if (ultimo) {
        const aberto = pedidoRef.current === ultimo;
        const idade = Date.now() - ultimo.abertoEm;
        // Negative when the device clock was set back: that would hold it for as long.
        const aparecendo = !ultimo.apareceu && idade >= 0 && idade < REFUSED_AFTER_MS;
        // One at a time, unless iOS refused to present it.
        if (aberto && (ultimo.apareceu || aparecendo)) return;
        // Replacing a modal that is still appearing, even one already asked to close, would leave
        // an empty screen over the app, taking every touch.
        if (aparecendo && Platform.OS === 'ios') return;
      }
      const state = store.getState();
      const dono = interfaceKey(state);
      const accountId = selectCurrentUserAccountId(state);
      if (!dono || !accountId) return;

      const pedido: Pedido = {
        id: (ultimo?.id ?? 0) + 1,
        displayId,
        dono,
        accountId,
        abertoEm: Date.now(),
        apareceu: false,
        enviando: false,
        largado: false,
      };
      pedidoRef.current = pedido;
      ultimoRef.current = pedido;
      setManterDepois(null);
      setSessao(novaSessao(pedido.id));
      consultar(pedido);
    },
    [consultar, store],
  );

  /** The opening a tap acts on; null when it is over, or when its request is in progress. */
  const pedidoLivre = (): Pedido | null => {
    const pedido = pedidoRef.current;
    return pedido && !pedido.enviando && aindaDoDono(pedido) ? pedido : null;
  };

  const avisa = useAvisoDoLead();
  const enviar = async (chamada: (pedido: Pedido) => Promise<void>, avisoKey: string) => {
    const pedido = pedidoLivre();
    if (!pedido) return;
    // Synchronous, so a double tap in the same frame cannot send twice.
    pedido.enviando = true;
    muda({ enviando: true, erro: null });
    const vale = () => pedidoRef.current === pedido || (pedido.largado && aindaDoDono(pedido));
    try {
      await chamada(pedido);
    } catch (error) {
      if (!vale()) return;
      const frase = recusaDoLembrete(error)?.frase ?? i18n.t('ARQOS_LEADS.LEMBRAR.ERRO');
      if (pedido.largado) {
        avisa(pedido.displayId, pedido.nome, frase);
        return;
      }
      pedido.enviando = false;
      // The keyboard would leave little room for the sentence.
      Keyboard.dismiss();
      muda({ enviando: false, erro: frase });
      return;
    }
    if (!vale()) return;
    if (!pedido.largado) fechar();
    avisa(pedido.displayId, pedido.nome, i18n.t(avisoKey));
    leadReload.reloadNow();
  };

  const { agora, prazo, lembrete, escolha, escolhida, nota, enviando, erro } = sessao;
  const opcoes = opcoesDeLembrete(agora);
  const { min, max } = limites(agora);
  const quando =
    escolha === 'ESCOLHER'
      ? dataLivre(escolhida, agora)
      : (opcoes.find(({ id }) => id === escolha)?.quando ?? null);
  const extenso = (em: Date) => quandoPorExtenso(em.getTime(), agora);
  const quadro = quadroDoPrazo(prazo, agora);
  const atual = lembrete && quandoPorExtenso(lembrete.quando, agora);

  const marcar = () => {
    if (!quando) return;
    const body = { quando: quando.toISOString(), nota: nota.trim() };
    enviar(
      ({ displayId, accountId }) => LembreteService.save(displayId, body, accountId),
      'ARQOS_LEADS.LEMBRAR.MARCADO',
    );
  };
  const remover = () =>
    enviar(
      ({ displayId, accountId }) => LembreteService.remove(displayId, accountId),
      'ARQOS_LEADS.LEMBRAR.REMOVIDO',
    );

  const escolherData = (data: Date) => muda({ escolha: 'ESCOLHER', escolhida: data, erro: null });
  const partida = escolhida ?? amanhaCedo(agora);
  // Android has one dialog for the day and another for the time. Giving up on either one leaves the
  // choice as it was.
  const abrirSeletores = () => {
    const pedido = pedidoRef.current;
    const pedir = (mode: 'date' | 'time', value: Date, aoEscolher: (data: Date) => void) =>
      DateTimePickerAndroid.open({
        mode,
        value,
        display: 'spinner',
        is24Hour: true,
        timeZoneName: FUSO,
        minimumDate: min,
        maximumDate: max,
        onChange: ({ type }, data) => {
          if (type === 'set' && data && pedidoRef.current === pedido) aoEscolher(data);
        },
      });
    pedir('date', partida, dia => pedir('time', dia, escolherData));
  };
  const abrirDataLivre = () => {
    if (Platform.OS === 'android') abrirSeletores();
    // The wheel already rests on a date: that is the one chosen.
    else escolherData(partida);
  };

  const abrirManter = useCallback(
    ({ displayId }: Pedido) => abrirFluxo('adiar', { conversationId: displayId }),
    [abrirFluxo],
  );
  // iOS drops a modal presented while another is still closing, so there the flow waits for the
  // sheet's onDismiss (an event Android does not have, nor need).
  const manterLead = () => {
    const pedido = pedidoLivre();
    if (!pedido) return;
    fechar();
    if (Platform.OS === 'ios') setManterDepois(pedido);
    else abrirManter(pedido);
  };
  const aoTerminarDeFechar = useCallback(() => {
    if (!manterDepois) return;
    setManterDepois(null);
    if (aindaDoDono(manterDepois)) abrirManter(manterDepois);
  }, [manterDepois, aindaDoDono, abrirManter]);
  useEffect(() => {
    if (!manterDepois) return undefined;
    return store.subscribe(() => {
      if (!aindaDoDono(manterDepois)) setManterDepois(null);
    });
  }, [manterDepois, store, aindaDoDono]);
  // Without onDismiss the tap would do nothing.
  useEffect(() => {
    if (!manterDepois || visible) return undefined;
    const timer = setTimeout(aoTerminarDeFechar, FADE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [manterDepois, visible, aoTerminarDeFechar]);

  useAoMudarDeTela(outroNaTela => {
    const pedido = pedidoRef.current;
    if (pedido && outroNaTela(pedido.displayId)) {
      pedido.largado = pedido.enviando;
      pedido.nome = selectLeadByDisplayId(store.getState(), pedido.displayId)?.nome;
      fechar();
    }
    if (manterDepois && outroNaTela(manterDepois.displayId)) setManterDepois(null);
  });

  const api = useMemo(() => ({ open }), [open]);

  return (
    <LembreteContext.Provider value={api}>
      <LeadAcoesProvider abrirLembrete={open}>{children}</LeadAcoesProvider>
      {/* A modal of its own for each opening: one that iOS refused could not be used again. */}
      <AttendanceModalShell
        key={sessao.pedidoId}
        visible={visible}
        title={i18n.t('ARQOS_LEADS.LEMBRAR.TITULO')}
        submitting={enviando}
        cancelLabel={i18n.t('ARQOS_LEADS.LEMBRAR.CANCELAR')}
        confirmLabel={i18n.t('ARQOS_LEADS.LEMBRAR.CONFIRMAR')}
        confirmDisabled={!quando}
        onConfirm={marcar}
        onCancel={fechar}
        onShow={aoAparecer}
        onDismiss={aoTerminarDeFechar}
        scroll
        error={erro}>
        <View style={tailwind.style('gap-3')}>
          {quadro ? <Quadro {...quadro} /> : null}
          {atual ? (
            <View style={tailwind.style('flex-row flex-wrap items-center justify-between gap-x-3')}>
              <Text style={tailwind.style('text-sm text-gray-950')}>
                {i18n.t('ARQOS_LEADS.LEMBRAR.ATUAL', { quando: atual })}
              </Text>
              <Link
                role="button"
                texto={i18n.t('ARQOS_LEADS.LEMBRAR.REMOVER')}
                disabled={enviando}
                onPress={remover}
              />
            </View>
          ) : null}
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel={i18n.t('ARQOS_LEADS.LEMBRAR.TITULO')}>
            {opcoes.map(opcao => (
              <Opcao
                key={opcao.id}
                rotulo={i18n.t(`ARQOS_LEADS.LEMBRAR.OPCAO.${opcao.id}`)}
                quando={extenso(opcao.quando)}
                passaDoPrazo={depoisDoPrazo(opcao.quando, prazo)}
                marcada={escolha === opcao.id}
                disabled={enviando}
                onPress={() => muda({ escolha: opcao.id, erro: null })}
              />
            ))}
            <Opcao
              rotulo={i18n.t('ARQOS_LEADS.LEMBRAR.OPCAO.ESCOLHER')}
              quando={escolhida && extenso(escolhida)}
              passaDoPrazo={depoisDoPrazo(dataLivre(escolhida, agora), prazo)}
              marcada={escolha === 'ESCOLHER'}
              disabled={enviando}
              onPress={abrirDataLivre}
            />
          </View>
          {escolha === 'ESCOLHER' && Platform.OS === 'ios' ? (
            <DateTimePicker
              mode="datetime"
              display="spinner"
              value={partida}
              minimumDate={min}
              maximumDate={max}
              timeZoneName={FUSO}
              locale={i18n.locale}
              themeVariant={tailwind.isDark ? 'dark' : 'light'}
              disabled={enviando}
              onChange={({ type }, data) => {
                if (type === 'set' && data) escolherData(data);
              }}
            />
          ) : null}
          <View style={tailwind.style('gap-1')}>
            <Text style={tailwind.style('text-sm font-inter-medium-24 text-gray-950')}>
              {i18n.t('ARQOS_LEADS.LEMBRAR.NOTA')}
            </Text>
            <TextInput
              accessibilityLabel={i18n.t('ARQOS_LEADS.LEMBRAR.NOTA')}
              value={nota}
              onChangeText={texto => muda({ nota: texto, erro: null })}
              multiline
              maxLength={NOTA_MAX}
              editable={!enviando}
              textAlignVertical="top"
              keyboardAppearance={tailwind.isDark ? 'dark' : 'light'}
              style={tailwind.style(
                'min-h-[64px] max-h-[160px] p-3 rounded-[12px] border border-blackA-A4 text-md text-gray-950',
              )}
            />
          </View>
          {quadro?.tom === 'ambar' ? (
            <View style={tailwind.style('flex-row flex-wrap items-center gap-x-1')}>
              <Text style={tailwind.style('text-sm text-gray-900')}>
                {i18n.t(
                  prazoVencido(prazo, agora)
                    ? 'ARQOS_LEADS.LEMBRAR.NAO_ADIA'
                    : 'ARQOS_LEADS.LEMBRAR.NAO_MUDA',
                )}
              </Text>
              <Link
                role="link"
                texto={i18n.t('ARQOS_LEADS.ACAO.ADIAR')}
                disabled={enviando}
                onPress={manterLead}
              />
            </View>
          ) : null}
        </View>
      </AttendanceModalShell>
    </LembreteContext.Provider>
  );
};
