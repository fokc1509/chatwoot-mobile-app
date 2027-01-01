# Meus leads no celular (corretor) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a new, opt-in interface in the app where the broker sees their leads grouped by what they need, and handles each one on a single screen.

**Architecture:** the server already computes the list (`arqos/meus_leads`); the app keeps it in its own slice, refreshed by a singleton "reload engine", and only picks text, colour and order. The `ChatScreen` route stays the single entry to a conversation: its component decides between the new lead screen and today's chat, so pushes, links and call screens need no change. Attendance modals are reused; what is new in them appears only with the new interface on.

**Tech Stack:** React Native 0.86, Expo 57, TypeScript, Redux Toolkit, redux-persist, React Navigation, i18n-js 3, Jest (react-test-renderer). No new dependency, no native module.

**Spec:** `docs/superpowers/specs/2027-01-01-arqos-meus-leads-celular-design.md` (approved). Screens: https://claude.ai/artifact/1iRa2oQLN568TkE7Lq6bPq

**Web reference (read only):** `cd ~/dev/cw-arqos-leads && git show origin/develop:<path>`. Never check out or edit it. Short names used below:
`WEB` = `app/javascript/dashboard/routes/dashboard/novaInterface`, `STORES` = `app/javascript/dashboard/stores`, `STR` = `app/javascript/dashboard/i18n/locale/{pt_BR,en}/arqosLeads.json`, `CONV` = `…/locale/{pt_BR,en}/conversation.json`, `HOST` = `app/javascript/dashboard/components/widgets/conversation/AttendanceFlowHost.vue`.

## Global Constraints

- Work only in `~/dev/cw-mobileapp-leads`, branch `feat/arqos-leads`. No push, no build, no Metro, no request to any server, no amend/rebase. `git add <explicit paths>`; trailer `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.
- The app never computes group (`coluna`), subgroup, reason, stage or deadline. It reads them from the server.
- With the new interface off, nothing changes on screen except the option in Settings. Existing specs stay unedited unless a task names them.
- Only the commercial inbox (Atendimento). Broker only: no supervision, board, drag or roulette allocation.
- No name, phone, message text or search term in logs, Sentry or analytics.
- A state is never shown by colour alone.
- Dates are in `America/Sao_Paulo` whatever the device zone.
- A bare server code never reaches the screen; an unknown code with a sentence shows the sentence; without one, `ATTENDANCE.ERROR`.
- Tones: background step 100, text 950, dot 700, border 400. ambar=amber, ardosia=slate, iris=iris, verde=teal, azul=blue, vermelho=ruby. Classes written in full.
- Strings: copied from `STR` under the same keys, top-level `ARQOS_LEADS`, in `src/i18n/pt_BR.json` and `en.json` (`{x}` → `%{x}`; plural `a | b` → `one`/`other` with `count`). Only the keys used.
- Touch targets 44 px; text contrast 4.5:1; large font wraps, never clips.
- Server fields stay snake_case, as in `src/store/ligacao`.

## Review Focus

1. The account is switched while a list request is in flight: the old account's leads must not appear (Task 3).
2. A push opens a lead with the app closed and the network slow: the conversation opens in at most 4 s, never an endless spinner (Task 8).
3. The server sends a group, subgroup or reason this version does not know: the lead stays visible, with neutral text and no raw key (Tasks 2 and 6).
4. The lead leaves the broker's hands while the screen is open and a reply is half-typed: a notice and back to the list, without sending (Task 8).
5. The device clock is wrong or in another zone: visits and reminders show São Paulo time (Task 2).

---

### Task 1: Access and the choice of interface

**Files:**
- Create: `src/store/arqos-interface/{arqosInterfaceSlice,arqosInterfaceActions,arqosInterfaceSelectors,arqosInterfaceService}.ts`, `src/hooks/useArqosInterfaceAccess.ts`
- Modify: `src/constants/arqos.ts`, `src/store/{reducers,persistConfig,index}.ts`, `src/navigation/tabs/AppTabs.tsx`, `src/screens/settings/SettingsScreen.tsx`, `src/i18n/{pt_BR,en}.json`
- Test: `src/store/arqos-interface/specs/*.spec.ts`, `src/hooks/specs/useArqosInterfaceAccess.spec.tsx`

**Interfaces:**
- Produces: `ARQOS_LEADS_ENABLED: boolean = true`; state `arqosInterface: { access: Record<string, boolean>; preference: Record<string, boolean> }`; `interfaceKey(state): string | null` = `` `${installationUrl}|${userId}|${accountId}` ``; `selectPodeUsarNova(state): boolean`; `selectNovaInterface(state): boolean` (enabled && access && preference); actions `checkAccess()` (thunk), `setPreference({ key, on })`, `accessDenied({ key })`.

- [ ] **Step 1: Failing tests.** Selector: false by default; true only with the three conditions; access and preference of another account, user or server do not count. Thunk over `GET arqos/meus_leads/acesso` (`{ pode_usar, supervisao, inbox_id }`, `skipGlobalErrorHandler`): stores `pode_usar`; network error, 5xx and timeout keep the last answer; 401 with the refusal body (`isPermissionDenied`), 403 and 404 store `false`; expired session keeps it; the answer is stored under the key captured when the request started. `auth/logout` keeps the slice.
- [ ] **Step 2:** `corepack pnpm exec jest src/store/arqos-interface src/hooks/specs/useArqosInterfaceAccess.spec.tsx` → FAIL (modules missing).
- [ ] **Step 3: Implement.** Persist the slice under its own key `arqosInterface` (its own `persistReducer`, name added to the root `blacklist`), and keep it in `rootReducer` on logout next to `auth` and `settings`. `useArqosInterfaceAccess` mirrors `useLigacaoAccess` (mount, account change, return to foreground) and runs in a null component inside the logged-in branch of `AppTabs`, because a push can open the app without `Tabs`.
- [ ] **Step 4: Settings.** First item of the preferences list, only when `selectPodeUsarNova`: title `ARQOS_LEADS.MENU.NOVA_INTERFACE`, a switch (`checked`), toggles `setPreference`. Test the item builder as a pure function `novaInterfaceItem({ podeUsar, on })`, `null` without access.
- [ ] **Step 5:** run the tests → PASS. Commit `feat(arqos): let the broker choose the new interface`.

### Task 2: Lead types, São Paulo dates and card texts

**Files:**
- Create: `src/store/lead/leadTypes.ts`, `src/utils/saoPaulo.ts`, `src/screens/leads/viewModel/{leadTexto,proximaAcao,leadTones}.ts`
- Modify: `src/i18n/{pt_BR,en}.json`
- Test: `src/utils/specs/saoPaulo.spec.ts`, `src/screens/leads/viewModel/specs/{leadTexto,proximaAcao}.spec.ts`

**Interfaces:**
- Produces:
  - `Lead` with the fields of the spec's server list: `id, display_id, coluna, subgrupo, motivo, etapa, negociacao, parado_em, nome, empreendimento: string | string[] | null, espera_desde, espera_resposta, supervisao_respondeu, adiado_ate, visita: { quando, status, pre_reserva } | null, visita_vencida, visita_atrasada, visita_sem_confirmacao, retomar: { desde, devolve_em, destino } | null, ultima_fala: { texto, de, em } | null, com_ia_desde, pedido_pendente, pode_abrir, em_corrida, lembrete: { quando, nota, prazo } | null, atualizada_em`; `Prazo = { tipo: string; em: string }`; `Vendido = { display_id, nome, empreendimento, vendido_em }`. Group-like fields are `string`, not unions.
  - `spParts(at: string | number): { year, month, day, hour, minute, weekday }`, `spToUtc({ year, month, day, hour, minute }): Date`, `spDaysBetween(at, now): number`.
  - From `leadTexto`, same names and behaviour as the web without the `t` argument: `tempoAte, diaDoAno, horaDoDia, quandoPorExtenso, prazoVencido, linhaDoLembrete, prazoDaFicha, visitaVenceu, nomeDaEtapa, linhaDeEstado, prazoDeDevolucao, textoDaJanela, oQueFazer`; plus `empreendimentoDe(lead)`, `cartaoDoLead(lead, agora): { nome, fala, empreendimento, prazo, estado, tom, acao, semConfirmacao, visitaVencida, anotacao, lembrete, selo, rotulo }` (the rules of `WEB/components/LeadCard.vue`, `rotulo` being the accessibility label).
  - `proximaAcao(lead, agora): { rotuloKey: string; flow: 'agendar' | null }`.
  - `TONES: Record<Tone, { fundo, texto, ponto, borda }>`.

- [ ] **Step 1: Failing tests.** Port every case of `WEB/specs/leadTexto.spec.js`, `proximaAcao.spec.js` and the text cases of `LeadCard.spec.js`, asserting the pt-BR text. Add: unknown `coluna`, `motivo`, `etapa`, `subgrupo` or `destino` → no exception and no string containing `ARQOS_LEADS` or `missing` (state falls back to an empty string, action to `null`); `spParts('2027-01-01T02:30:00Z')` → 31/12/2026 23:30; `spToUtc` of 09:00 on 02/01/2027 → `12:00Z`; both with `TZ` of Tokyo and Los Angeles.
- [ ] **Step 2:** `corepack pnpm exec jest src/utils/specs/saoPaulo.spec.ts src/screens/leads` → FAIL.
- [ ] **Step 3: Implement.** `saoPaulo.ts` uses one module-level `Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hourCycle: 'h23', … }).formatToParts` and falls back to UTC-3 when the zone is missing (as `hojeSP` does).
- [ ] **Step 4:** run → PASS. Commit `feat(arqos): port the lead card texts of the web`.

### Task 3: The list in the store and when it reloads

**Files:**
- Create: `src/store/lead/{leadService,leadActions,leadSlice,leadSelectors,leadOrder,leadReload}.ts`, `src/hooks/useLeadsReload.ts`
- Modify: `src/store/{reducers,index}.ts`, `src/utils/actionCable.ts`, `src/navigation/tabs/AppTabs.tsx`
- Test: `src/store/lead/specs/{leadSlice,leadOrder,leadReload,leadService}.spec.ts`, `src/utils/specs/actionCable*.spec.ts` (new cases)

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces: state `leads: { accountId, leads: Lead[], vendidos: Vendido[], geradoEm: string | null, status: 'ocioso' | 'carregando' | 'pronto' | 'erro' }` (not persisted: root `blacklist`); thunk `fetchLeads()`; `selectLeadByDisplayId(state, id)`, `selectLeadsStatus`, `selectLeadsGeradoEm`, `selectVendidos`, `selectLeads`; `sortLeads(coluna: string, leads: Lead[]): Lead[]`; singleton `leadReload: { start({ load, interessa }), stop(), onEvent({ displayId, assigneeIds }), request(), reloadNow(): Promise<void>, reloadUntil(reflected: () => boolean): Promise<void> }`.

- [ ] **Step 1: Failing tests.** Order: the cases of `STORES/specs/arqosMeusLeads.spec.js` (per group, no time goes last, `display_id` breaks ties); unknown group → most recent message first. Slice: account change empties it at once and drops the late answer; logout empties; error keeps the previous list with `status: 'erro'`; background reload never goes back to `'carregando'`; missing `vendidos` → `[]`. Refusal (`isPermissionDenied`) dispatches `accessDenied` and never logs out. Engine, with fake timers, the cases of `STORES/specs/arqosRecarga.spec.js`: every 60 s; 5 s between event reloads, the extra ones becoming one; nothing in background and a reload on return if an event was missed or 60 s passed; events during the first load ask for one more; `reloadNow` ignores the 5 s; `stop` cancels everything; calls while stopped do nothing.
- [ ] **Step 2:** `corepack pnpm exec jest src/store/lead src/utils/specs` → FAIL.
- [ ] **Step 3: Implement.** `leadReload` takes visibility from `AppState`. Cable: `message.created`, `conversation.created`, `conversation.status_changed`, `conversation.updated` and `assignee.changed` call `leadReload.onEvent` with the display id and the assignee ids (`assigneeIds: []` when the assignee is not a user); `onConnected` calls `leadReload.request()`. `interessa`: the lead is in the list or the user is the assignee. `useLeadsReload` starts the engine while `selectNovaInterface` is true, restarts it on account change and stops it otherwise; it runs in the same null component of Task 1.
- [ ] **Step 4:** run → PASS. Commit `feat(arqos): keep the broker's leads fresh in their own slice`.

### Task 4: Attendance modals in the new interface

**Files:**
- Modify: `src/store/attendance/{attendanceTypes,attendanceService,attendanceActions,attendanceRules}.ts`, `src/screens/chat-screen/components/attendance/{attendanceFlowViewModel.ts,AttendanceFlowHost.tsx,AdiarModal.tsx,ConfirmModal.tsx}`, `src/i18n/{pt_BR,en}.json`
- Test: specs of those files (new cases only)

**Interfaces:**
- Consumes: branch `fix/arqos-recusas-atendimento`, merged into this one before the task (`in_reply_to`, `pedidoEnviado`, `minimo`, `posVisita`, `conflict`); `selectNovaInterface`; `leadReload`.
- Produces: flow `'encerrar'` (body `{ action_type: 'encerrar_visita', bucket: null, motivo: null }`, confirm-only); `useAttendanceFlow().open(flow, ctx)` unchanged, `ctx` gains `onDone?: () => void`; `AttendanceActionResult = { pedidoEnviado: boolean; confirmacao?: string }`; `AttendanceStatus` gains `feedback_minimo?`, `pedido_a_aprovar?`, `pedido_vencido?`, `empreendimento_em_lancamento?`.

- [ ] **Step 1: Failing tests**, each also asserting that with the new interface off the result is today's:
  - Manter lead: on opening reads `attendance_action/status`; shows the minimum with `LABEL_FEEDBACK`, `GARANTIA` + `GARANTIA_CLIENTE` or `PEDIDO` + `PEDIDO_APROVADO`, or the refusal `pedido_vencido` with Confirm disabled; no status → none of these lines. A late answer for another opening is ignored. Copy from `CONV` `ADIAR_MODAL`.
  - Final notice: `pedidoEnviado` → "Pedido enviado à supervisão"; otherwise `leadReload.reloadUntil` and, if the lead has `pedido_pendente === 'adiamento'`, the same notice; else "Lead mantido por 15 dias"; if the list failed to load, no notice of success beyond the closing of the modal and the list's own error.
  - Refused (any 422 with a sentence): the modal stays, shows the sentence and keeps the text; reopening the same lead brings the text back, another lead starts empty.
  - Aguardar lançamento: required empreendimento from `VISITA_EMPREENDIMENTOS`, preselected by `empreendimento_em_lancamento` only if nothing was picked; sent as `empreendimento`; 422 `empreendimento` keeps the modal with `EMPREENDIMENTO_RECUSADO`; 422 `nao_aplicavel` → `ATTENDANCE.ERROR`; an unknown code with a sentence (e.g. `prazo_vencido`) shows the sentence.
  - Agendar visita: `confirmacao` `janela_fechada` / `falhou` → `SUCCESS_JANELA_FECHADA` / `SUCCESS_CONFIRMACAO_FALHOU`; `corretor_so_supervisao` → `CORRETOR_SO_SUPERVISAO`.
  - Encerrar: `ENCERRAR_VISITA_CONFIRM` copy; 422 `terminal`, `linha_ia`, `sem_visita_vencida` → `ATTENDANCE.ERROR`.
  - Any success calls `leadReload.request()` and `ctx.onDone`.
- [ ] **Step 2:** `corepack pnpm exec jest src/store/attendance src/screens/chat-screen/components/attendance` → FAIL.
- [ ] **Step 3: Implement.** Decisions in `attendanceFlowViewModel.ts`; components only render. Extras apply to every opening of the modal while the new interface is on, including from a button inside the conversation. Fields stay usable with the keyboard open.
- [ ] **Step 4:** run → PASS. Commit `feat(arqos): show the server's rules in the attendance modals of the new interface`.

### Task 5: Lembrar depois

**Files:**
- Create: `src/store/lead/lembreteService.ts`, `src/screens/leads/viewModel/lembrete.ts`, `src/screens/leads/components/LembreteHost.tsx`
- Modify: `src/navigation/index.tsx`, `src/i18n/{pt_BR,en}.json`
- Test: `src/store/lead/specs/lembreteService.spec.ts`, `src/screens/leads/viewModel/specs/lembrete.spec.ts`, `src/screens/leads/components/specs/LembreteHost.spec.tsx`

**Interfaces:**
- Consumes: Tasks 2–4.
- Produces: `LembreteService.get(displayId): Promise<{ prazo: Prazo | null; lembrete: { quando, nota } | null }>`, `.save(displayId, { quando, nota })`, `.remove(displayId)` over `conversations/:id/lembrete`; `opcoesDeLembrete(agora)`, `limites(agora)`, `depoisDoPrazo(quando, prazo)`, `quadroDoPrazo(prazo, agora): { titulo?: string; texto: string; tom: 'ambar' | 'ardosia' } | null`; `useLembrete().open(displayId: number)` from a provider placed inside `AttendanceFlowProvider`.

- [ ] **Step 1: Failing tests.** Options: Hoje à tarde (15h) only up to 14h, Amanhã às 9h, Em 3 dias (9h), all São Paulo, with the device in another zone; limits now…+90 days 23:59; frame texts for each deadline type and an unknown type → `null`. Host: current reminder with remove; note up to 300; Confirm disabled without a valid date or while sending; 422 with `code` on opening closes and shows the sentence; other failure on opening keeps the sheet without the frame; success shows `MARCADO`/`REMOVIDO` and calls `leadReload.reloadNow()`; save error keeps the sheet and shows the sentence or `LEMBRAR.ERRO`; a late answer of a previous opening is ignored; "Manter lead" closes the sheet and then opens the flow `adiar`.
- [ ] **Step 2:** `corepack pnpm exec jest src/screens/leads src/store/lead` → FAIL.
- [ ] **Step 3: Implement** on `AttendanceModalShell`, body scrollable. Free date: `@react-native-community/datetimepicker`, `display="spinner"`, `timeZoneName="America/Sao_Paulo"`, date then time on Android. On iOS the next modal opens only after `onDismiss` (see `switchToAgendar`).
- [ ] **Step 4:** run → PASS. Commit `feat(arqos): add the reminder sheet`.

### Task 6: The Leads tab

**Files:**
- Create: `src/screens/leads/LeadsScreen.tsx`, `src/screens/leads/viewModel/leadListViewModel.ts`, `src/screens/leads/components/{LeadCard,LeadFilters,LeadGroupHeader,VendidosList,Etiqueta}.tsx`, `src/screens/leads/useRelogio.ts`, `src/navigation/stack/LeadsStack.tsx`, `src/svg-icons` icons `LeadsIcon{Filled,Outline}` and `AlarmIcon`
- Modify: `src/navigation/stack/index.ts`, `src/navigation/tabs/{AppTabs,Tabs,BottomTabBar}.tsx`
- Test: `src/screens/leads/viewModel/specs/leadListViewModel.spec.ts`, `src/screens/leads/specs/LeadsScreen.spec.tsx`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces: `buildLeadList({ leads, filtro, busca, paradosAberto }): { filtros: { id, titulo, tom, total }[]; rows: Row[]; filtroAtivo: string }`, `Row = { type: 'grupo' | 'subgrupo' | 'lead'; key; … }`; tab route `Leads`; a card tap does `StackActions.push('ChatScreen', { conversationId: lead.display_id })`.

- [ ] **Step 1: Failing view-model tests.** Order Precisam de você, Em atendimento, Visita marcada, Pós-visita, Em negociação, Com a IA, Parados; empty groups absent; Parados collapsed, with its four subgroups, empty ones absent; unknown group at the end and unknown subgroup at the end of Parados, title "Outros"; filters with totals, "Todos" first; a filtered group comes open; a filter whose group emptied returns to "todos"; search ignores accents and case, matches name and empreendimento (also as a list), opens Parados and applies with the filter.
- [ ] **Step 2: Failing screen tests.** First load, empty, no search result, error on top of the previous list with "Tentar de novo", pull to refresh calls `reloadNow`, card label equals `rotulo`, the alarm button opens the reminder and is absent in Com a IA, Vendidos at the end and not tappable, hidden while filtering or searching.
- [ ] **Step 3:** `corepack pnpm exec jest src/screens/leads` → FAIL.
- [ ] **Step 4: Implement** with FlashList; `useRelogio` ticks every 30 s, only while focused. In `Tabs`, with `selectNovaInterface`: `Leads` first and initial, no `Conversations`, `tabBarAccessibilityLabel` from `BARRA.LEADS`; otherwise exactly today's tabs. The conversation selection state must be cleared when the interface changes (the bar hides in `Select`).
- [ ] **Step 5:** run, plus `corepack pnpm exec jest src/navigation` → PASS. Commit `feat(arqos): add the Leads tab`.

### Task 7: Separate the chat body from its screen

**Files:**
- Create: `src/screens/chat-screen/useConversationSetup.ts`, `src/screens/chat-screen/ChatWindow.tsx`
- Modify: `src/screens/chat-screen/ChatScreen.tsx`
- Test: `src/screens/chat-screen/specs/useConversationSetup.spec.tsx`

**Interfaces:**
- Produces: `ChatWindow({ conversationId })`; `useConversationSetup(conversationId)` (assignable agents, missing inboxes, Meta templates); `useConversationFetch({ conversationId, primaryActorId, primaryActorType }): { conversation, error, fetching, retry }` (fetch, macros, notification read).

- [ ] **Step 1: Failing test** of the hooks: same dispatches as today for a loaded conversation, a missing one, a missing inbox (asked once) and an account change.
- [ ] **Step 2:** run → FAIL. **Step 3:** move the code, no behaviour change; `ChatScreen` uses it. **Step 4:** `corepack pnpm exec jest src/screens/chat-screen` → PASS.
- [ ] **Step 5:** Commit `refactor(arqos): share the chat body between screens`.

### Task 8: The lead screen and every way into it

**Files:**
- Create: `src/screens/leads/LeadScreen.tsx`, `src/screens/leads/components/{LeadHeader,EtapaFaixa,LeadTabs,LeadResumoIA}.tsx`, `src/screens/leads/viewModel/janela.ts`, `src/navigation/ConversationRoute.tsx`, `src/navigation/useLeadRoute.ts`
- Modify: `src/navigation/tabs/AppTabs.tsx`, `src/screens/inbox/components/InboxItemContainer.tsx`, `src/utils/camelCaseKeys.ts` or `src/types/Conversation.ts` if `janela_24h` is not carried
- Test: `src/navigation/specs/useLeadRoute.spec.tsx`, `src/screens/leads/viewModel/specs/janela.spec.ts`, `src/screens/leads/specs/LeadScreen.spec.tsx`

**Interfaces:**
- Consumes: Tasks 1–7.
- Produces: `useLeadRoute(conversationId): 'conferindo' | 'lead' | 'conversa' | 'saiu'`; `janelaDeResposta(conversation, inbox, agora): { aberta: boolean; fechaEm: number | null } | null`.

- [ ] **Step 1: Failing route tests.** Old interface → `conversa` at once, without a request. New: lead in the list → `lead`; not in it → one reload, then `lead` or `conversa`; list failed or took more than 4000 ms → `conversa`, and a late answer does not switch the screen; once `lead`, leaving the list → `saiu`; a list error while open keeps `lead`; a new `conversationId` or account decides again.
- [ ] **Step 2: Failing tests of the rest.** `janela`: the cases of `WEB/specs/janela.spec.js`. Screen: header with name, empreendimento, call button through `useArqosCallButton` and "Mais ações"; deadline and 24 h window labels; stage strip with five marks, the current one written out with the negotiation state, read as one label; next action: flow `agendar`, or the Conversa tab with the reply field focused, or the templates when the window is closed (`MetaTemplatePicker`), or the notice `AVISO.JANELA_FECHADA` without templates; `pode_abrir` false → summary only, and no conversation request; `saiu` → notice `SAIU_DA_CARTEIRA` and back; with the keyboard open only name, call and "Mais ações" remain.
- [ ] **Step 3:** run → FAIL.
- [ ] **Step 4: Implement.** `ConversationRoute` becomes the component of the `ChatScreen` route, same name and params: that is what makes pushes, links, Ligações, previous conversations and the call screens' "already open" check work unchanged. Split panes keep `ChatScreen`. Both tabs stay mounted so a draft is not lost. Reuse `ApprovalBanner`. In the new interface `InboxItemContainer` does not fetch the conversation before opening: for a lead with the IA the server refuses it. Losing the lead also by assignee: when the conversation gets another assignee, stop showing it at once and reload the list.
- [ ] **Step 5:** `corepack pnpm exec jest src/navigation src/screens/leads src/screens/inbox src/screens/call` → PASS. Commit `feat(arqos): open the lead screen from every entry`.

### Task 9: Actions and Ficha

**Files:**
- Create: `src/screens/leads/viewModel/{leadAcoes,leadFicha}.ts`, `src/screens/leads/components/{LeadAcoesSheet,LeadFicha}.tsx`
- Modify: `src/screens/leads/LeadScreen.tsx`
- Test: `src/screens/leads/viewModel/specs/{leadAcoes,leadFicha}.spec.ts`, `src/screens/leads/components/specs/{LeadAcoesSheet,LeadFicha}.spec.tsx`

**Interfaces:**
- Consumes: Tasks 2–8.
- Produces: `acoesDoLead(lead): { id: 'reabrir' | 'encerrar' | 'agendar' | 'retomar' | 'lembrar' | 'adiar' | 'aguardar' | 'ia' | 'discard'; rotuloKey: string; perigo?: true }[]`.

- [ ] **Step 1: Failing tests of the actions.** The cuts and order of `WEB/components/LeadAcoes.vue`: Reabrir only when `parado_em === 'adiados'`; Voltar ao atendimento with `visita_vencida` or `motivo === 'visita_sem_data'`; Retomar when `aguardando_lancamento`; "Mudar lembrete" with a reminder; Manter lead and Aguardar lançamento only when not parked and not `espera_resposta`; Descartar last and marked. Reabrir: `toggleConversationStatus` to open, `reloadUntil`, then `REABERTO` or `NAO_REABRIU` by what the list says; a second tap while running does nothing. Passar à IA and Descartar go back to the list (`onDone`); a discard that became a request stays.
- [ ] **Step 2: Failing tests of the Ficha.** The cases of `WEB/specs/LeadFicha.spec.js`: deadline asked only with the Ficha open and again when the lead changes, omitted on refusal, failure or `pedido_pendente`; visit date and situation; reminder; phone, e-mail, filled attributes by type; lived stages from the `stage:` labels.
- [ ] **Step 3:** run → FAIL. **Step 4: Implement**; the sheet closes before a modal opens (iOS). **Step 5:** `corepack pnpm exec jest src/screens/leads` → PASS. Commit `feat(arqos): add the lead's actions and details`.

### Task 10: Whole check

- [ ] **Step 1:** at the same time: `corepack pnpm exec jest`, `corepack pnpm exec tsc --noEmit`, `corepack pnpm lint` → all green.
- [ ] **Step 2:** `git diff develop --stat` shows no existing spec changed beyond the ones named here, no native file and no dependency.
- [ ] **Step 3:** list every `ARQOS_LEADS` key used in the code and confirm it exists in both languages (a spec that walks the two files and the source).
- [ ] **Step 4:** write `docs/superpowers/plans/2027-01-01-arqos-meus-leads-celular-teste.md`: the device script of the spec ("Testes e aceite"), in Portuguese, one action and one expected result per line. Commit `docs(arqos): device test script of the leads screens`.
