import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import { useStore } from 'react-redux';

import I18n from '@/i18n';
import { useAppDispatch, useAppSelector } from '@/hooks';
import { useAoMudarDeTela, useAvisoDoLead } from '@/navigation/useOutroNaTela';
import { attendanceActions } from '@/store/attendance/attendanceActions';
import { ADIAR_MOTIVO_MIN, canDirectDiscard } from '@/store/attendance/attendanceRules';
import type { RootState } from '@/store';
import { selectCurrentUserAccountId, selectUser } from '@/store/auth/authSelectors';
import { interfaceKey, selectNovaInterface } from '@/store/arqos-interface/arqosInterfaceSelectors';
import { selectConversationById } from '@/store/conversation/conversationSelectors';
import { leadReload } from '@/store/lead/leadReload';
import { selectLeadByDisplayId, selectLeads, selectLeadsStatus } from '@/store/lead/leadSelectors';
import {
  INITIAL_FLOW_SESSION,
  avisoDoManter,
  flowOutcome,
  flowSessionReducer,
  manterNaLista,
  soPediuDescarte,
  tiraOLead,
  submitFlow,
  type ActiveFlow,
  type AttendanceFlow,
  type AttendanceFlowContext,
  type FlowDeps,
  type FlowInput,
  type FlowSession,
} from './attendanceFlowViewModel';
import { AdiarModal } from './AdiarModal';
import { AgendarVisitaModal } from './AgendarVisitaModal';
import { createLatestRequestGuard, type RequestToken } from './approvalViewModel';
import { ConfirmModal, type ConfirmScope } from './ConfirmModal';
import { DiscardModal } from './DiscardModal';
import { EMPTY_VISITA_FORM, prefillVisita, type VisitaFormState } from './visitaViewModel';

/** Confirm-only flows and their copy. */
const CONFIRM_SCOPES: Partial<Record<AttendanceFlow, ConfirmScope>> = {
  ia: 'IA_CONFIRM',
  enviar_msg: 'ENVIAR_MSG_CONFIRM',
  retomar: 'RETOMAR_CONFIRM',
  encerrar: 'ENCERRAR_VISITA_CONFIRM',
};

export interface AttendanceFlowApi {
  /** Opens the flow's modal; nothing is sent until the agent confirms. */
  open: (flow: AttendanceFlow, ctx: AttendanceFlowContext) => void;
}

/** Longest wait for the adiar modal's onDismiss (its fade takes well under this). */
const ADIAR_DISMISS_TIMEOUT_MS = 1000;

/** Longest the visit form is held for the refetch; then the store copy can be confirmed. */
const PREFILL_TIMEOUT_MS = 4000;

const rascunhoKey = ({ dono, flow, ctx }: Pick<ActiveFlow, 'dono' | 'flow' | 'ctx'>): string =>
  [dono, flow, ctx.conversationId].join('|');

const AttendanceFlowContextRef = createContext<AttendanceFlowApi | null>(null);

export const useAttendanceFlow = (): AttendanceFlowApi => {
  const api = useContext(AttendanceFlowContextRef);
  if (!api) throw new Error('useAttendanceFlow must be used inside AttendanceFlowProvider');
  return api;
};

/** As the list has it or, for a conversation that is not in it, as its contact is called. */
const nomeDoLead = (state: RootState, displayId: number): string | null | undefined => {
  const lead = selectLeadByDisplayId(state, displayId);
  return lead ? lead.nome : selectConversationById(state, displayId)?.meta?.sender?.name;
};

/** Lets a screen wrap the flows opened from inside it. */
export const AttendanceFlowScope = AttendanceFlowContextRef.Provider;

/**
 * Global host (port of cw-arqos AttendanceFlowHost.vue), mounted once around the
 * navigator so the chat header, the conversation actions sheet and the conversation
 * list menu share the same modals.
 */
export const AttendanceFlowProvider = ({ children }: { children: React.ReactNode }) => {
  const dispatch = useAppDispatch();
  const user = useAppSelector(selectUser);
  const accountId = useAppSelector(selectCurrentUserAccountId);
  const [session, dispatchSession] = useReducer(flowSessionReducer, INITIAL_FLOW_SESSION);
  // Synchronous mirror so a double tap in the same frame cannot submit twice.
  const sessionRef = useRef<FlowSession>(INITIAL_FLOW_SESSION);
  const update = useCallback((action: Parameters<typeof flowSessionReducer>[1]) => {
    sessionRef.current = flowSessionReducer(sessionRef.current, action);
    dispatchSession(action);
  }, []);

  const canDirect = canDirectDiscard(user, accountId ?? null);

  /** The requests of a flow, which says how it was opened. */
  const depsDe = useCallback(
    (active: ActiveFlow): FlowDeps => ({
      runAction: (conversationId, body) =>
        dispatch(
          attendanceActions.runAttendanceAction({
            conversationId,
            body,
            novaInterface: active.nova,
          }),
        ).unwrap(),
      clickOption: payload =>
        dispatch(
          attendanceActions.clickOption({
            ...payload,
            refresh: !(active.nova && tiraOLead(active)),
            novaInterface: active.nova,
          }),
        ).unwrap(),
    }),
    [dispatch],
  );

  const store = useStore<RootState>();

  // Texts of refused requests (`rascunhoKey`). In memory only.
  const rascunhosRef = useRef(new Map<string, string>());
  /** Before a motivo modal closes: the text of a refused request comes back with the lead. */
  const guardaRascunho = useCallback((motivo: string) => {
    const { active, submitting } = sessionRef.current;
    if (!active?.recusa || submitting || !motivo.trim()) return;
    rascunhosRef.current.set(rascunhoKey(active), motivo);
  }, []);

  const statusGuardRef = useRef(createLatestRequestGuard());
  const readStatus = useCallback(
    async (conversationId: number) => {
      const token = statusGuardRef.current.begin(conversationId);
      try {
        const status = await dispatch(
          attendanceActions.fetchAttendanceStatus(conversationId),
        ).unwrap();
        if (!statusGuardRef.current.isCurrent(token, conversationId)) return;
        update({ type: 'status', status });
      } catch {
        // Without it the modal tells no rule, and the server still answers the action.
      }
    },
    [dispatch, update],
  );

  const [visitaInitial, setVisitaInitial] = useState<VisitaFormState>(EMPTY_VISITA_FORM);
  const visitaGuardRef = useRef(createLatestRequestGuard());
  // Request holding the visit form; the token (not a boolean) restarts the cap per opening.
  const [prefillToken, setPrefillToken] = useState<RequestToken | null>(null);
  const releasePrefill = useCallback(() => setPrefillToken(null), []);
  useEffect(() => {
    if (!prefillToken) return undefined;
    const timer = setTimeout(releasePrefill, PREFILL_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [prefillToken, releasePrefill]);
  // Opens with the store copy, then re-seeds once: the AI may have written the
  // pre-reservation after the conversation list loaded.
  const prefillAgendar = useCallback(
    async (conversationId: number) => {
      const token = visitaGuardRef.current.begin(conversationId);
      setPrefillToken(token);
      const seed = () =>
        setVisitaInitial(
          prefillVisita(
            selectConversationById(store.getState(), conversationId)?.customAttributes,
            new Date(),
          ),
        );
      seed();
      // Never throws: when it fails the store copy stays.
      await dispatch(attendanceActions.refreshConversation(conversationId));
      if (!visitaGuardRef.current.isCurrent(token, conversationId)) return;
      seed();
      releasePrefill();
    },
    [dispatch, store, releasePrefill],
  );

  // A push link may change the account with a modal open. The store tells it at once, before a tap
  // or an answer can find the flow under another owner.
  const trocasRef = useRef(0);
  useEffect(
    () =>
      store.subscribe(() => {
        const { active } = sessionRef.current;
        if (!active) return;
        const dono = interfaceKey(store.getState());
        if (active.dono === dono) return;
        update({ type: 'dono', dono });
        if (sessionRef.current.active) return;
        trocasRef.current += 1;
        releasePrefill();
      }),
    [store, update, releasePrefill],
  );

  /**
   * The last request of the open flow. `largado`: its modal closed before the answer, which is
   * still told.
   */
  const envioRef = useRef({ motivo: '', largado: false });

  const open = useCallback<AttendanceFlowApi['open']>(
    (flow, ctx) => {
      // An ignored open (another flow already active) must not touch the prefill.
      if (sessionRef.current.active) return;
      envioRef.current = { motivo: '', largado: false };
      const nova = selectNovaInterface(store.getState());
      const dono = interfaceKey(store.getState());
      const key = rascunhoKey({ dono, flow, ctx });
      const rascunho = nova ? rascunhosRef.current.get(key) : undefined;
      rascunhosRef.current.delete(key);
      update({ type: 'open', flow, ctx, canDirect, dono, nova, rascunho });
      if (flow === 'agendar') prefillAgendar(ctx.conversationId);
      if (nova && (flow === 'adiar' || flow === 'aguardar')) readStatus(ctx.conversationId);
    },
    [update, canDirect, prefillAgendar, readStatus, store],
  );

  // iOS drops a modal presented while another is still closing, so there agendar waits
  // for the adiar modal's onDismiss (an event Android does not have, nor need).
  const [adiarClosing, setAdiarClosing] = useState(false);
  const switchToAgendar = useCallback(
    (motivo: string) => {
      const before = sessionRef.current;
      guardaRascunho(motivo);
      update({ type: 'switch', flow: 'agendar' });
      const { active } = sessionRef.current;
      // Refused switch (submitting, or a second tap while adiar fades out).
      if (!active || sessionRef.current === before) return;
      setAdiarClosing(Platform.OS === 'ios');
      prefillAgendar(active.ctx.conversationId);
    },
    [update, prefillAgendar, guardaRascunho],
  );
  const adiarDismissed = useCallback(() => setAdiarClosing(false), []);
  // Without onDismiss the session would stay open with no modal, blocking every flow.
  useEffect(() => {
    if (!adiarClosing) return undefined;
    const timer = setTimeout(adiarDismissed, ADIAR_DISMISS_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [adiarClosing, adiarDismissed]);

  const cancel = useCallback(() => {
    update({ type: 'cancel' });
    // Confirm is held meanwhile, so cancelling is the only way to close while prefilling.
    releasePrefill();
  }, [update, releasePrefill]);
  const cancelMotivo = useCallback(
    (motivo: string) => {
      guardaRascunho(motivo);
      cancel();
    },
    [guardaRascunho, cancel],
  );
  const clearError = useCallback(
    (changed?: 'empreendimento') => update({ type: 'clearError', changed }),
    [update],
  );

  const avisa = useAvisoDoLead();
  /** The server may have made it a request to the supervision: the list tells which. */
  const avisaQuandoListado = useCallback(
    async (displayId: number, nome: string | null | undefined) => {
      const before = store.getState();
      const lead = () => selectLeadByDisplayId(store.getState(), displayId);
      await leadReload.reloadUntil(() => manterNaLista(lead()));
      const state = store.getState();
      const reloaded =
        selectLeads(state) !== selectLeads(before) && selectLeadsStatus(state) === 'pronto';
      if (!reloaded || interfaceKey(state) !== interfaceKey(before)) return;
      avisa(displayId, nome, I18n.t(avisoDoManter(lead())));
    },
    [store, avisa],
  );

  useAoMudarDeTela(outroNaTela => {
    const { active, submitting } = sessionRef.current;
    if (!active?.nova || !outroNaTela(active.ctx.conversationId)) return;
    if (submitting) envioRef.current.largado = true;
    else guardaRascunho(envioRef.current.motivo);
    update({ type: 'larga' });
    releasePrefill();
    setAdiarClosing(false);
  });

  const submit = useCallback(
    async (input: FlowInput) => {
      const before = sessionRef.current;
      if (!before.active || before.submitting) return;
      const { flow, ctx, nova } = before.active;
      // Taken before sending: the action may take the lead off the list.
      const nome = nova ? nomeDoLead(store.getState(), ctx.conversationId) : null;
      const envio = { motivo: input.adiarMotivo ?? input.aguardarMotivo ?? '', largado: false };
      envioRef.current = envio;
      update({ type: 'submit' });
      ctx.onSending?.(true);
      const trocas = trocasRef.current;
      const closed = () =>
        trocasRef.current !== trocas ||
        (envio.largado && interfaceKey(store.getState()) !== before.active?.dono);
      const deps = depsDe(before.active);
      const clickOption: FlowDeps['clickOption'] = payload =>
        // The button is of the conversation of the previous owner.
        closed() ? Promise.reject(new Error('Flow closed')) : deps.clickOption(payload);
      const result = await submitFlow({ ...deps, clickOption }, before, input);
      if (!result || closed()) {
        ctx.onSending?.(false);
        return;
      }
      // The status may have arrived meanwhile, with the minimum in force.
      const active = envio.largado ? null : sessionRef.current.active;
      const outcome = flowOutcome(flow, result, active ?? before.active);
      if (!envio.largado) update({ type: 'finish', outcome });
      // Without its modal, what it would say there goes to the notice, and the text to the draft.
      else if (!outcome.close && envio.motivo) {
        rascunhosRef.current.set(rascunhoKey(before.active), envio.motivo);
      }
      const naJanela = outcome.inlineError ?? outcome.recusa;
      const aviso = outcome.toast ?? (envio.largado ? naJanela : null);
      if (aviso) avisa(ctx.conversationId, nome, aviso);
      const feito = result.status === 'success';
      if (feito) ctx.onDone?.({ pedido: soPediuDescarte(before.active) });
      ctx.onSending?.(false);
      if (!feito) return;
      if (result.messageKey === null) avisaQuandoListado(ctx.conversationId, nome);
      else leadReload.request();
    },
    [depsDe, update, avisa, avisaQuandoListado, store],
  );

  const api = useMemo(() => ({ open }), [open]);
  // While a modal fades out after reset, keep rendering the last flow's copy
  // (title, request mode) instead of falling back to the defaults.
  const lastActiveRef = useRef<FlowSession['active']>(null);
  if (session.active) lastActiveRef.current = session.active;
  const flow = session.active?.flow;
  const shown = session.active ?? lastActiveRef.current;
  // The motivo modals keep their own: adiar fades out with the visit flow already active.
  const lastMotivoRef = useRef<{ adiar?: ActiveFlow; aguardar?: ActiveFlow }>({});
  if (session.active && (flow === 'adiar' || flow === 'aguardar')) {
    lastMotivoRef.current[flow] = session.active;
  }
  const { adiar, aguardar } = lastMotivoRef.current;

  return (
    <AttendanceFlowContextRef.Provider value={api}>
      {children}
      <DiscardModal
        visible={flow === 'discard' || flow === 'discard_request_legacy'}
        requestMode={shown?.requestMode ?? false}
        submitting={session.submitting}
        onSubmit={discard => submit({ discard })}
        onCancel={cancel}
      />
      <AdiarModal
        visible={flow === 'adiar'}
        submitting={session.submitting}
        minimo={adiar?.minimo ?? ADIAR_MOTIVO_MIN}
        posVisita={adiar?.posVisita}
        nova={adiar?.nova}
        regra={adiar?.regra}
        recusa={adiar?.recusa}
        rascunho={adiar?.rascunho}
        error={session.error}
        onClearError={clearError}
        onSubmit={adiarMotivo => submit({ adiarMotivo })}
        onCancel={cancelMotivo}
        onAgendarVisita={switchToAgendar}
        onDismiss={adiarDismissed}
      />
      <AdiarModal
        scope="AGUARDAR_MODAL"
        visible={flow === 'aguardar'}
        submitting={session.submitting}
        minimo={aguardar?.minimo ?? ADIAR_MOTIVO_MIN}
        nova={aguardar?.nova}
        recusa={aguardar?.recusa}
        sugestao={aguardar?.sugestao}
        rascunho={aguardar?.rascunho}
        error={session.error}
        onClearError={clearError}
        onSubmit={(aguardarMotivo, aguardarEmpreendimento) =>
          submit({ aguardarMotivo, aguardarEmpreendimento })
        }
        onCancel={cancelMotivo}
      />
      <AgendarVisitaModal
        visible={flow === 'agendar' && !adiarClosing}
        submitting={session.submitting}
        nova={shown?.nova}
        error={session.error}
        initial={visitaInitial}
        prefilling={prefillToken !== null}
        onClearError={clearError}
        onSubmit={visita => submit({ visita })}
        onCancel={cancel}
      />
      <ConfirmModal
        visible={!!flow && !!CONFIRM_SCOPES[flow]}
        scope={(shown && CONFIRM_SCOPES[shown.flow]) ?? 'IA_CONFIRM'}
        submitting={session.submitting}
        onConfirm={() => submit({})}
        onCancel={cancel}
      />
    </AttendanceFlowContextRef.Provider>
  );
};
