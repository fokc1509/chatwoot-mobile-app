# Agendar visita, aguardando lançamento e motivo da fila — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring to the Arqos Atendimento app the attendance actions the web gained after October (agendar visita, aguardando lançamento, retomar atendimento, the adiar shortcut, the two new follow-up frames) and the priority-reason badge of the call queue.

**Architecture:** Same shape as phase 4: pure rules in `src/store/attendance/`, a pure view-model per modal in `src/screens/chat-screen/components/attendance/`, thin React Native components that render that state, one global `AttendanceFlowProvider`. All behavior is ported from the web client of `cw-arqos`; the server is not touched.

**Tech Stack:** React Native 0.76.9, Expo 52, TypeScript, Redux Toolkit, Jest (pure tests, no RN testing library), `pnpm`.

**Spec:** `docs/superpowers/specs/2026-12-25-arqos-visita-lancamento-design.md`

## Global Constraints

- Branch `feat/arqos-visita-lancamento` (already created on top of `feat/arqos-acoes`). Work only in `~/dev/cw-mobileapp`.
- Source of truth is the web client at tag `v4.20.2-arqos7.27.4` in `~/dev/cw-arqos`. Read files there with `git -C ~/dev/cw-arqos show v4.20.2-arqos7.27.4:<path>`; never check out or modify that repository.
- pt-BR copy is copied literally from the web's `app/javascript/dashboard/i18n/locale/pt_BR/conversation.json` (`CONVERSATION.ATTENDANCE.*`) into `src/i18n/pt_BR.json` under `ATTENDANCE.*`; the same keys go into `src/i18n/en.json` with the web's `en` text. Interpolation in the app is `%{count}` style — follow the existing `ATTENDANCE.ADIAR_MODAL.COUNTER` entry.
- No new dependency, native or not. No server change, no deploy, no credentials.
- Nothing may change for non-commercial inboxes (`isCommercialInbox` false).
- Conversations, messages and inboxes are camelCased in the store (`customAttributes.visitaAgendada`, `visitaPreReserva`); attendance request bodies and status responses stay snake_case.
- Tests: Jest specs beside the code in `specs/`, pure functions only. Commands: `pnpm test -- <path>`, `pnpm lint`, `pnpm exec tsc --noEmit`. The suite had 526 passing tests before this plan; it must stay green.
- Commit after each task; commit messages in English, conventional prefix `feat(attendance):` / `feat(ligacoes):`.

## Review Focus

1. A follow-up button with frame `agendar_modal` / `aguardar_modal` tapped in the app must open the modal and only post the click (with `frame_confirmed`) after the action succeeds — never as a direct click. (Task 1 and Task 3 tests.)
2. A snoozed conversation on the broker line must offer "Agendar visita" and nothing else from the attendance menu; a conversation with `aguardando-lancamento` must offer "Retomar" and not "Adiar". (Task 1 tests.)
3. A pre-reservation with a past date, an off-grid time (`08:30`, `19:30`, `10:15`) or an unknown/differently-cased empreendimento must open the modal with that field empty or canonicalized, not crash or send garbage. (Task 2 tests.)
4. A server refusal on agendar keeps the modal open with the pt-BR text; an unknown refusal code closes nothing silently — it shows the generic error inline. `PENDENTE_SUPERVISAO` on aguardar closes the modal and toasts the server text. (Task 3 tests.)
5. "Today" is computed in `America/Sao_Paulo`, so at 22:30 in São Paulo (01:30 UTC next day) the first selectable date is still the São Paulo date. (Task 2 test.)

---

### Task 1: Rules, types and menu

**Files:**
- Modify: `src/store/attendance/attendanceTypes.ts`
- Modify: `src/store/attendance/attendanceRules.ts`
- Modify: `src/store/attendance/attendanceMenu.ts`
- Test: `src/store/attendance/specs/attendanceRules.spec.ts`, `src/store/attendance/specs/attendanceMenu.spec.ts`

**Interfaces — Produces:**

```ts
// attendanceTypes.ts
export type OptionFlow = 'direct' | 'discard' | 'adiar' | 'ia' | 'enviar_msg'
  | 'discard_request_legacy' | 'agendar' | 'aguardar' | 'retomar';
export type AttendanceActionType = /* existing */ | 'agendar_visita' | 'aguardar_lancamento' | 'retomar_atendimento';
export type AttendanceActionBody = {
  action_type: AttendanceActionType;
  bucket: DiscardBucket | null;
  motivo: string | null;
  data?: string;            // YYYY-MM-DD
  hora?: string;            // HH:MM
  empreendimento?: string;
};
export type VisitaInput = { data: string; hora: string; empreendimento: string };

// attendanceRules.ts
export const LINHA_CORRETOR_LABEL = 'fup-corretor';
export const AGUARDANDO_LANCAMENTO_LABEL = 'aguardando-lancamento';
export const buildAgendarBody: (input: VisitaInput) => AttendanceActionBody;      // bucket/motivo null
export const buildAguardarBody: (motivo: string) => AttendanceActionBody;         // bucket null
export const buildRetomarBody: () => AttendanceActionBody;                        // bucket/motivo null

// attendanceMenu.ts
export type AttendanceMenuItem = 'descartar' | 'adiar' | 'ia' | 'agendar' | 'aguardar' | 'retomar';
export const ATTENDANCE_MENU_FLOWS: Record<AttendanceMenuItem, Exclude<OptionFlow, 'direct' | 'enviar_msg' | 'discard_request_legacy'>>;
// MenuInput gains: labels: string[] | null | undefined
```

- [ ] **Step 1: Write the failing tests**

`attendanceRules.spec.ts` (add):
- `resolveOptionFlow` with a commercial inbox and a follow-up message: `{frame:'agendar_modal'}` → `'agendar'`; `{frame:'aguardar_modal'}` → `'aguardar'`; legacy `{value:'aguardar_lancamento'}` without frame → `'aguardar'`; the same three in a non-commercial inbox → `'direct'`.
- `buildAgendarBody({data:'2026-12-30',hora:'10:30',empreendimento:'Alameda'})` equals `{action_type:'agendar_visita',bucket:null,motivo:null,data:'2026-12-30',hora:'10:30',empreendimento:'Alameda'}`.
- `buildAguardarBody('aguarda Alameda')` equals `{action_type:'aguardar_lancamento',bucket:null,motivo:'aguarda Alameda'}`; `buildRetomarBody()` equals `{action_type:'retomar_atendimento',bucket:null,motivo:null}`.

`attendanceMenu.spec.ts` (add; `c` = commercial inbox, existing cases get `labels: []` and must keep their results):

| status | labels | expected `attendanceMenuItems` |
|---|---|---|
| open | `['fup-corretor']` | `['descartar','agendar','aguardar','adiar','ia']` |
| open | `['fup-corretor','aguardando-lancamento']` | `['descartar','agendar','retomar','ia']` |
| open | `['aguardando-lancamento']` | `['descartar','retomar','ia']` |
| pending | `['fup-corretor']` | `['descartar','agendar']` |
| snoozed | `['fup-corretor']` | `['agendar']` |
| snoozed | `[]` | `[]` |
| resolved | `['fup-corretor']` | `['agendar','adiar','ia']` |
| open | `undefined` | `['descartar','adiar','ia']` |
| non-commercial inbox, any | `['fup-corretor']` | `null` |

Also: `headerStatusAction` results are unchanged for every existing case when `labels` is passed.

- [ ] **Step 2: Run and see them fail**

Run: `pnpm test -- src/store/attendance/specs/attendanceRules.spec.ts src/store/attendance/specs/attendanceMenu.spec.ts`
Expected: FAIL (missing exports / wrong lists).

- [ ] **Step 3: Implement**

Types as in Interfaces. In `attendanceRules.ts`: `FRAME_FLOWS` gains `agendar_modal: 'agendar'`, `aguardar_modal: 'aguardar'`; `LEGACY_VALUE_FLOWS` gains `aguardar_lancamento: 'aguardar'`; add the three builders and the two label constants. In `attendanceMenu.ts` port `ResolveAction.vue` (`app/javascript/dashboard/components/buttons/ResolveAction.vue`): `canAgendar = labels includes fup-corretor`; `canAguardar = canAgendar && status === 'open' && !aguardando`; `canRetomar = aguardando`; Adiar is dropped when `aguardando` (and stays absent for pending/snoozed as today). Order of the returned list: descartar, agendar, aguardar, retomar, adiar, ia. `ATTENDANCE_MENU_FLOWS` gains `agendar:'agendar'`, `aguardar:'aguardar'`, `retomar:'retomar'`.

- [ ] **Step 4: Run tests** — same command, expected PASS. Then `pnpm exec tsc --noEmit`: the only new errors allowed are exhaustiveness errors in `attendanceFlowViewModel.ts` and the three menu consumers (fixed in Tasks 3 and 5). If there are any, add the minimal placeholder to keep `tsc` green: in consumers pass `labels` (see Task 5, do it now if trivial) and in `flowActionBody` return `null` for the new flows with a `// Task 3` comment.

- [ ] **Step 5: Commit** — `feat(attendance): rules and menu for visit, awaiting-launch and resume`

---

### Task 2: Visit form view-model

**Files:**
- Create: `src/screens/chat-screen/components/attendance/visitaViewModel.ts`
- Test: `src/screens/chat-screen/components/attendance/specs/visitaViewModel.spec.ts`

Port of `AttendanceAgendarVisitaModal.vue` logic.

**Interfaces — Produces:**

```ts
export const VISITA_HORARIOS: string[];                 // '09:00' … '19:00', 30-min steps, 21 items
export const VISITA_EMPREENDIMENTOS = ['Vista Alta', 'BLVD Alti', 'Alameda'] as const;
export const VISITA_DIAS = 90;                          // selectable window, in days from today
export const hojeSP: (now: Date) => string;             // YYYY-MM-DD in America/Sao_Paulo
export const visitaDatas: (now: Date) => { value: string; label: string }[]; // VISITA_DIAS entries, first = hojeSP(now)
export interface VisitaFormState { data: string; hora: string; empreendimento: string }
export const EMPTY_VISITA_FORM: VisitaFormState;
export const prefillVisita: (customAttributes: Record<string, unknown> | null | undefined, now: Date) => VisitaFormState;
export const visitaValid: (form: VisitaFormState) => boolean;
export const visitaErrorKey: (code: string | undefined) => string | null; // i18n key or null
```

Call recorded in the spec's "Fica com quem constrói": the date is chosen from a list of the next 90 days (no native date picker, so no new build). `label` format: `sex, 26/12/2026` (weekday abbreviation in pt-BR, lower case, no trailing dot), computed from the `value` parts — not from the device time zone.

- [ ] **Step 1: Write the failing tests**

- `VISITA_HORARIOS` has length 21, first `'09:00'`, second `'09:30'`, last `'19:00'`.
- `hojeSP(new Date('2026-12-26T01:30:00Z'))` → `'2026-12-25'`; `hojeSP(new Date('2026-12-25T15:00:00Z'))` → `'2026-12-25'`.
- `visitaDatas(new Date('2026-12-26T01:30:00Z'))`: length 90, `[0]` equals `{value:'2026-12-25', label:'sex, 25/12/2026'}`, `[7].value` equals `'2027-01-01'`.
- `prefillVisita` with `now = 2026-12-25T15:00:00Z`:
  - `{visitaAgendada:{data:'2026-12-30',hora:'10:30',empreendimento:'alameda'}, visitaPreReserva:{data:'2026-12-28',hora:'09:00',empreendimento:'Vista Alta'}}` → `{data:'2026-12-30',hora:'10:30',empreendimento:'Alameda'}` (confirmed visit wins, name canonicalized).
  - only `visitaPreReserva` as above → its values.
  - `{visitaPreReserva:{data:'2026-12-01',hora:'08:30',empreendimento:'Outro'}}` → `EMPTY_VISITA_FORM`.
  - hours `'19:30'` and `'10:15'` → `hora: ''`; `data: '30/12/2026'` → `data: ''`; today's date is kept.
  - `null`, `{}`, `{visitaAgendada:'x'}`, `{visitaAgendada:{data:5}}` → `EMPTY_VISITA_FORM`.
- `visitaValid`: false while any field is empty, true with the three filled.
- `visitaErrorKey`: `terminal`→`ATTENDANCE.AGENDAR_MODAL.ERRORS.TERMINAL`, and likewise `linha_ia`→`LINHA_IA`, `formato`→`FORMATO`, `data_passada`→`DATA_PASSADA`, `fora_da_grade`→`FORA_DA_GRADE`, `empreendimento`→`EMPREENDIMENTO`; `'nao_sei'`, `undefined`, `'toString'` → `null`.

- [ ] **Step 2: Run** `pnpm test -- src/screens/chat-screen/components/attendance/specs/visitaViewModel.spec.ts` — FAIL (module not found).

- [ ] **Step 3: Implement** the exports. `hojeSP` uses `Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit' })`; if that throws in the runtime (Hermes without the zone), fall back to `now` minus 3 hours read in UTC (São Paulo has no DST). Date arithmetic for `visitaDatas` in UTC from the `hojeSP` parts.

- [ ] **Step 4: Run** — PASS.

- [ ] **Step 5: Commit** — `feat(attendance): visit form view-model`

---

### Task 3: Flow view-model and error codes

**Files:**
- Modify: `src/store/attendance/attendanceActions.ts`
- Modify: `src/screens/chat-screen/components/attendance/attendanceFlowViewModel.ts`
- Test: `src/store/attendance/specs/attendanceActions.spec.ts`, `src/screens/chat-screen/components/attendance/specs/attendanceFlowViewModel.spec.ts`

**Interfaces — Consumes:** Task 1 builders and types; Task 2 `VisitaFormState`, `visitaValid`, `visitaErrorKey`.

**Interfaces — Produces:**

```ts
// attendanceActions.ts
export interface AttendanceError { code?: string; reason?: string; message: string }
// reason = raw `error` string of a 422 body when it looks like a machine code (/^[a-z_]+$/), e.g. 'fora_da_grade'.
// narrowAttendanceError keeps `reason` when it is a non-empty string.

// attendanceFlowViewModel.ts
export interface FlowInput { discard?: DiscardFormState; adiarMotivo?: string; aguardarMotivo?: string; visita?: VisitaFormState }
export type FlowResult =
  | { status: 'success'; messageKey: string }
  | { status: 'error'; code?: string; reason?: string; message: string }
  | { status: 'invalid' };
export type FlowSessionAction = /* existing */ | { type: 'switch'; flow: AttendanceFlow };
```

Behavior to implement (web `AttendanceFlowHost.vue` `runAction` and handlers):

- `flowInputValid`: `agendar` → `visitaValid(input.visita)`; `aguardar` → `adiarValid(input.aguardarMotivo ?? '')`; `retomar` → true.
- `flowActionBody`: `agendar` → `buildAgendarBody`; `aguardar` → `buildAguardarBody(trimmed)`; `retomar` → `buildRetomarBody()`.
- `SUCCESS_KEYS`: `agendar_visita: 'ATTENDANCE.AGENDAR_MODAL.SUCCESS'`, `aguardar_lancamento: 'ATTENDANCE.AGUARDAR_MODAL.SUCCESS'`, `retomar_atendimento: 'ATTENDANCE.RETOMAR_CONFIRM.SUCCESS'`.
- `flowOutcome` on error:
  - `agendar`: stay open; `inlineError = I18n.t(visitaErrorKey(result.reason))` when the key exists, otherwise `result.message` when it is not a bare machine code, otherwise `I18n.t('ATTENDANCE.ERROR')`.
  - `aguardar`: `code === 'PENDENTE_SUPERVISAO'` → close, toast `result.message`; `code === 'MOTIVO_REQUIRED'` → stay open with `I18n.t('ATTENDANCE.AGUARDAR_MODAL.MOTIVO_REQUIRED')`; anything else → stay open with `result.message` (same as adiar keeps the text).
  - `retomar`: close and toast (same as `ia`).
- `flowSessionReducer` `switch`: only when `active.flow === 'adiar'` and not submitting; result keeps `ctx.conversationId`, drops `ctx.replayClick`, sets `flow`, clears `error`. Any other state is returned unchanged.
- `submitFlow` is unchanged in shape; `toFlowError` carries `reason`.

- [ ] **Step 1: Write the failing tests**

`attendanceActions.spec.ts`: `runAttendanceAction` rejecting with a 422 `{error:'fora_da_grade'}` yields `{reason:'fora_da_grade', message: <any string>}`; with `{error:'Aguarde a decisão da supervisão.', code:'PENDENTE_SUPERVISAO'}` yields `code:'PENDENTE_SUPERVISAO'`, `message:'Aguarde a decisão da supervisão.'` and no `reason`. `narrowAttendanceError({reason:'linha_ia', message:'x'})` keeps `reason`.

`attendanceFlowViewModel.spec.ts`:
- `flowInputValid('agendar', {})` false; with a full `visita` true. `flowInputValid('aguardar', {aguardarMotivo:'abcd'})` false, `'abcde'` true. `flowInputValid('retomar', {})` true.
- `flowActionBody('agendar', {visita:{data:'2026-12-30',hora:'10:30',empreendimento:'Alameda'}}, true)` deep-equals the Task 1 body; `'aguardar'` trims the motivo; `'retomar'` body.
- `successMessageKey` for the three.
- `flowOutcome('agendar', {status:'error', reason:'fora_da_grade', message:'fora_da_grade'})` → `{close:false, toast:null, inlineError:I18n.t('ATTENDANCE.AGENDAR_MODAL.ERRORS.FORA_DA_GRADE')}`.
- `flowOutcome('agendar', {status:'error', reason:'xyz', message:'xyz'})` → `inlineError` equals `I18n.t('ATTENDANCE.ERROR')`, `close:false`.
- `flowOutcome('aguardar', {status:'error', code:'PENDENTE_SUPERVISAO', message:'Aguarde'})` → `{close:true, toast:'Aguarde', inlineError:null}`.
- `flowOutcome('aguardar', {status:'error', code:'MOTIVO_REQUIRED', message:'m'})` → stays open with the AGUARDAR_MODAL copy.
- `flowOutcome('retomar', {status:'error', message:'e'})` → `{close:true, toast:'e', inlineError:null}`.
- Reducer `switch`: from an open `adiar` session with `ctx = {conversationId:7, replayClick:{…}}` → `active.flow === 'agendar'`, `active.ctx` deep-equals `{conversationId:7}`, `error === null`; while `submitting` → unchanged; from an `ia` session → unchanged; with no active flow → unchanged.
- `submitFlow` with an `agendar` session that has `replayClick`: `runAction` is called before `clickOption`, and `clickOption` receives `frameConfirmed: true`; when `runAction` rejects, `clickOption` is not called.

- [ ] **Step 2: Run** `pnpm test -- src/store/attendance/specs/attendanceActions.spec.ts src/screens/chat-screen/components/attendance/specs/attendanceFlowViewModel.spec.ts` — FAIL.

- [ ] **Step 3: Implement** as described. The pt-BR keys referenced by the tests are added to `src/i18n/pt_BR.json` and `en.json` in this task (all of `ATTENDANCE.AGENDAR_MODAL.*`, `ATTENDANCE.AGUARDAR_MODAL.*`, `ATTENDANCE.RETOMAR_CONFIRM.*`, `ATTENDANCE.ADIAR_MODAL.AGENDAR_HINT`, `ATTENDANCE.ADIAR_MODAL.AGENDAR_LINK`, plus menu labels `ATTENDANCE.AGENDAR_VISITA`, `ATTENDANCE.AGUARDAR_LANCAMENTO`, `ATTENDANCE.RETOMAR_ATENDIMENTO`), copied from the web file named in Global Constraints. If an existing key path for menu labels differs (check how "Adiar"/"Mover p/ IA" are keyed today), follow the existing path.

- [ ] **Step 4: Run** — PASS; `pnpm exec tsc --noEmit` clean.

- [ ] **Step 5: Commit** — `feat(attendance): flow logic for visit, awaiting-launch and resume`

---

### Task 4: Modals and host

**Files:**
- Modify: `src/screens/chat-screen/components/attendance/AdiarModal.tsx`
- Create: `src/screens/chat-screen/components/attendance/AgendarVisitaModal.tsx`
- Modify: `src/screens/chat-screen/components/attendance/ConfirmModal.tsx`
- Modify: `src/screens/chat-screen/components/attendance/AttendanceFlowHost.tsx`

**Interfaces — Consumes:** Tasks 2 and 3.

No new pure logic here, so no new spec file; the gate is `tsc`, lint and the full suite. Keep every decision in the view-models already tested.

- [ ] **Step 1: `AdiarModal`** gains props `scope?: 'ADIAR_MODAL' | 'AGUARDAR_MODAL'` (default `'ADIAR_MODAL'`) and `onAgendarVisita?: () => void`. All copy comes from `ATTENDANCE.${scope}.*`. With scope `AGUARDAR_MODAL` it renders the `HELP` paragraph above the label. With scope `ADIAR_MODAL` and `onAgendarVisita` set it renders `AGENDAR_HINT` followed by a pressable `AGENDAR_LINK` (accessibilityRole `link`, disabled while `submitting`).

- [ ] **Step 2: `AgendarVisitaModal`** — props `{ visible; submitting; error: string | null; initial: VisitaFormState; onClearError(); onSubmit(form: VisitaFormState); onCancel() }`. Built on `AttendanceModalShell` (title/description/confirm/cancel from `ATTENDANCE.AGENDAR_MODAL`), three rows (Data, Horário, Empreendimento) each opening the existing `OptionSheet` from `src/screens/meta-templates/components/OptionSheet.tsx` with `visitaDatas(new Date())`, `VISITA_HORARIOS`, `VISITA_EMPREENDIMENTOS`. State resets to `initial` each time `visible` turns true. Confirm disabled while `!visitaValid(form)`. Changing any field calls `onClearError` when there is an error. The error text renders like in `AdiarModal` (`accessibilityRole="alert"`).

- [ ] **Step 3: `ConfirmModal`** — `ConfirmScope` gains `'RETOMAR_CONFIRM'` (title, description, confirm from `ATTENDANCE.RETOMAR_CONFIRM`; cancel label as the other scopes).

- [ ] **Step 4: `AttendanceFlowHost`**
  - Render a second `AdiarModal` with `scope="AGUARDAR_MODAL"`, visible when `flow === 'aguardar'`, submitting `{ aguardarMotivo }`.
  - The existing adiar modal receives `onAgendarVisita`, which dispatches `{ type: 'switch', flow: 'agendar' }` and then runs the same prefill as opening agendar.
  - `AgendarVisitaModal` visible when `flow === 'agendar'`, submitting `{ visita }`, `error={session.error}`.
  - `ConfirmModal` also visible for `flow === 'retomar'` with scope `RETOMAR_CONFIRM`.
  - Prefill: when a flow `agendar` opens (from `open` or from the switch), dispatch `conversationActions.fetchConversation(conversationId)` and ignore its failure, then read the conversation from the store and compute `prefillVisita(conversation?.customAttributes, new Date())`; keep it in host state passed as `initial`. The modal opens immediately with the store copy and is re-seeded once if the refetch brings different values before the agent touched any field.
  - The fade-out rule already in the host (`lastActiveRef`) must keep the right scope for the new flows.

- [ ] **Step 5: Verify** — `pnpm exec tsc --noEmit` clean; `pnpm lint` no new warnings in the touched files; `pnpm test` whole suite PASS.

- [ ] **Step 6: Commit** — `feat(attendance): visit, awaiting-launch and resume modals`

---

### Task 5: Menu entry points

**Files:**
- Modify: `src/screens/conversations/components/conversation-actions/UpdateStatus.tsx`
- Modify: `src/screens/chat-screen/conversation-actions/ConversationActions.tsx`
- Modify: `src/screens/chat-screen/conversation-actions/components/ConversationBasicActions.tsx`
- Modify: `src/screens/chat-screen/components/chat-header/ChatHeaderContainer.tsx`

**Interfaces — Consumes:** Task 1 `attendanceMenuItems({ inbox, status, labels })`, `ATTENDANCE_MENU_FLOWS`.

- [ ] **Step 1:** Every call of `attendanceMenuItems` / `headerStatusAction` passes the conversation's `labels` (`selectedConversation?.labels`, and the equivalent in the chat screen; if the chat screen selects only the status today, select the labels the same way).
- [ ] **Step 2:** Wherever the three current items are rendered (label + icon per `AttendanceMenuItem`), add the three new ones with labels `ATTENDANCE.AGENDAR_VISITA`, `ATTENDANCE.AGUARDAR_LANCAMENTO`, `ATTENDANCE.RETOMAR_ATENDIMENTO`. Reuse icons that already exist in `src/svg-icons` (a calendar, a clock/hourglass and an undo/reopen icon); do not add icon assets if suitable ones exist. Any `Record<AttendanceMenuItem, …>` must be exhaustive so `tsc` enforces it.
- [ ] **Step 3:** The header main button keeps its behavior (`headerStatusAction` unchanged).
- [ ] **Step 4: Verify** — `pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm test` PASS.
- [ ] **Step 5: Commit** — `feat(attendance): visit, awaiting-launch and resume in the action menus`

---

### Task 6: Priority reason in the call queue

**Files:**
- Modify: `src/store/ligacao/ligacaoTypes.ts`
- Modify: `src/screens/ligacoes/ligacaoViewModel.ts`
- Modify: `src/screens/ligacoes/components/LigacaoLeadCard.tsx`
- Modify: `src/store/ligacao/specs/ligacaoMockData.ts`, `src/i18n/pt_BR.json`, `src/i18n/en.json`
- Test: `src/screens/ligacoes/specs/ligacaoViewModel.spec.ts`

**Interfaces — Produces:**

```ts
// ligacaoTypes.ts — LigacaoLead gains (optional: older servers omit it)
motivo?: 'falha_template' | 'experimento_meta' | string | null;
// ligacaoViewModel.ts
export const getMotivoLabel: (motivo: string | null | undefined) => string | null;
// LigacaoCardView gains: motivoLabel: string | null
```

- [ ] **Step 1: Failing tests** — `getMotivoLabel('falha_template')` equals `I18n.t('LIGACOES.MOTIVO.FALHA_TEMPLATE')`; `'experimento_meta'` equals `I18n.t('LIGACOES.MOTIVO.EXPERIMENTO_META')`; `null`, `undefined`, `''`, `'outro'`, `'constructor'` → `null`. `getCardView` of a lead with `motivo: 'falha_template'` has that `motivoLabel`; of a lead without the field has `motivoLabel: null`.
- [ ] **Step 2: Run** `pnpm test -- src/screens/ligacoes/specs/ligacaoViewModel.spec.ts` — FAIL.
- [ ] **Step 3: Implement.** Copy the two pt-BR texts from the web (`git -C ~/dev/cw-arqos grep -n "FALHA_TEMPLATE" v4.20.2-arqos7.27.4 -- app/javascript/dashboard/i18n/locale/pt_BR` finds the file; the `en` sibling has the English text). In `LigacaoLeadCard` render the badge next to the lead name only when `motivoLabel` is not null, using the app's existing badge/pill style in that card.
- [ ] **Step 4: Run** — PASS; then the full gate: `pnpm test` (all), `pnpm lint`, `pnpm exec tsc --noEmit`.
- [ ] **Step 5: Commit** — `feat(ligacoes): priority reason badge on queue cards`
