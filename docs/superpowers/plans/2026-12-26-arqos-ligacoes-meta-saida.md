# Arqos outbound Meta calls — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** A broker places a WhatsApp (Meta) call to the customer from the conversation header or the Fila de Ligações, with Meta's call-permission flow.

**Architecture:** JS only. A new outbound thunk in the Arqos adapter creates the WebRTC offer with upstream's engine, calls the server's `connect`, applies the SDP answer from the `whatsapp_call.answer` socket event and marks the call active on WebRTC connected. Every end path of an outbound call uses `terminate`, never `pass`.

**Tech Stack:** React Native 0.86 / Expo 57, TypeScript, Redux Toolkit, Jest.

**Spec:** `docs/superpowers/specs/2026-12-26-arqos-ligacoes-meta-saida-design.md` (binding; "Contrato do servidor" and "Comportamento do app" carry the exact fields, limits and copy).

## Global Constraints

- JS/TS only: no change under `modules/`, native projects, `app.config.ts`, `package.json`.
- An Arqos call never reaches an upstream endpoint (`CallService.*`). An OUTBOUND Arqos call never sends `pass`: every end path sends `terminate` (with `device_id`).
- No behavior or traffic change for users without a Meta-calling inbox or for upstream voice calls; `getVoiceCallProvider` untouched.
- Limits: `connect` timeout 20 s; ring limit 60 s from the `connect` response without WebRTC connected; 20 s connect watchdog after the answer is applied (reuse stage 1's).
- Copy (pt-BR, exact): "Pedido de permissão enviado ao cliente. Você será avisado quando ele autorizar." / "O cliente autorizou a ligação. Toque em Ligar." / "O cliente não autorizou a ligação." / "O cliente não atendeu." / "Não foi possível ligar por esta inbox." / "A ligação foi encerrada." — keys under `CONVERSATION.CALLS.ARQOS.*`, en + pt_BR.
- No phone dialer (`tel:`) anywhere in the call flow.
- Logs: step + call id only. Minimal hunks in upstream-owned files.
- A Metro dev server may run from the checkout: do not start/stop it.

## Review Focus

- End tapped while `connect` is in flight, and `connect` with no response: no call left ringing on the customer's phone; lookup then `terminate`.
- `answer` event before the `connect` response; `answer` for a call this device did not place; a second `answer`.
- Any path that could send `pass` for an outbound call: red button before connected, answering an inbound call while dialing (`releaseLocalCall`), connect failure, system-UI end, the `pending` reconcile.
- `terminated` during dialing, during ringing, after connected; ring limit vs. late answer.
- 202 permission branch: microphone released, no call left in the store, `permission_update` for another conversation or after app restart.

---

### Task 1: Contract pieces

**Files:** `src/services/voice/arqos/arqosCallService.ts`, `arqosCallTypes.ts`, `arqosCallErrors.ts`, new `arqosOutbound.ts` (pure helpers) + specs; new slice state for permission waits in `src/store/call/` (Arqos file) + spec.

**Produces:**
- `ArqosCallService.connect(conversationDisplayId: number, sdp: string, accountId: number): Promise<{ kind: 'ringing'; callId: string; inboxId: number } | { kind: 'permission_required'; inboxId: number }>` — 20 s timeout; no `device_id`.
- `classifyArqosConnectError(error): 'forbidden' | 'session' | 'unsettled' | 'failed'` — 401 refusal body → forbidden; 401 otherwise → session; no response or 5xx other than 500 → unsettled; else failed.
- `fixAnswerSetup(sdp: string): string` — replaces `a=setup:actpass` with `a=setup:active`, otherwise returns the input unchanged.
- `arqosOutboundCall(args): LiveCallInput` — `backend: 'arqos'`, `direction: 'outbound'`, `callSid`, `conversationDisplayId`, `inboxId`, `accountId`, caller name/phone from the conversation; no `ringExpiresAt`.
- Permission state: `arqosPermissionSlice` (or fields in an existing Arqos slice) keyed by `accountId:conversationDisplayId` with `'waiting' | 'approved' | 'denied'`; actions `permissionRequested`, `permissionUpdated`, `permissionCleared`; selector `selectArqosCallPermission(state, accountId, displayId)`; cleared on logout.
- i18n keys for the six strings.

- [ ] Failing specs for each item (200, 202, each error class, timeout value, SDP rewrite cases, reducer transitions); implement; gates; commit.

### Task 2: Outbound flow

**Files:** `src/store/call/arqosOutboundActions.ts` (new) + spec; minimal hunks in `src/store/call/arqosCallActions.ts`, `arqosCallEvents.ts`, `arqosCallHandlers.ts`, `arqosCallSync.ts`, `src/utils/actionCable.ts`, `src/store/call/callActions.ts` (delegations only).

**Consumes:** Task 1; upstream `webrtcEngine.createOffer/applyAnswer`, the early-outbound-event store, `systemCall.startOutgoing`, stage 1's connected handler, watchdog and conversation lookup.

**Produces:**
- `arqosOutboundActions.start({ accountId, conversationDisplayId, inboxId?, caller }): thunk → 'ringing' | 'permission_required' | 'forbidden' | 'failed' | 'busy' | 'cancelled'` implementing spec items 3–6 and 8–9: join lock; offer; `connect`; on `ringing` add the call, report the outgoing call to the system, arm the 60 s ring limit; on `permission_required` release media, dispatch `permissionRequested`, toast; unsettled → local cleanup + detached lookup (3 tries, 3 s) terminating only an outbound ringing call of this user; End during `connect` → cancelled and `terminate` if a call id arrives.
- `arqosCallHandlers.answer(store, event)` — applies `fixAnswerSetup(sdp)` to the local outbound call with that `call_id`; buffers it when the `connect` response has not arrived; ignores unknown ids and repeats; arms the 20 s watchdog; WebRTC connected → `setCallActive`, clears the ring limit.
- `arqosCallHandlers.permissionUpdate(store, event)` — `permissionUpdated` + toast (approved/denied) only when this device was waiting or the conversation is known; other accounts ignored.
- Outbound end paths: `arqosCallActions.end`, the decline/`rejectIncomingCall` delegation, `releaseLocalCall`, connection-lost, system-UI end and failures send `terminate` for `direction: 'outbound'` at any stage; `pass` is unreachable for outbound (assert in tests by a mock that throws).
- `reconcileArqosPending` never removes or modifies outbound calls; socket `terminated` for the outbound call ends it with "A ligação foi encerrada." when not yet connected (no toast after connected); ring limit → `terminate` + "O cliente não atendeu.".

- [ ] Failing specs with real reducers and fake timers covering every Review Focus line; implement; gates; commit.

### Task 3: Entry points, texts, leftovers, test guide

**Files:** conversation header (`ChatHeaderContainer.tsx` or the Arqos equivalent), contact call options, the outgoing-call screen status texts, `src/screens/ligacoes*` + `leadCall.ts`; `docs/arqos/desenvolvimento.md`, `docs/arqos/fase5-ligacoes-apos-upstream.md`.

- Header call button for conversations whose inbox passes `hasArqosMetaCalling`, contact has a phone, no call in progress; disabled while dialing; highlighted with an "autorizado" hint when `selectArqosCallPermission` is `approved` or the conversation's `call_permission_status` is APPROVED; tap → `arqosOutboundActions.start`. Pure selector `selectArqosCallButton(state, conversation): 'hidden' | 'idle' | 'approved' | 'waiting' | 'busy'` with spec.
- Outgoing screen: "Chamando…" until connected, then the timer; hold hidden; red button ends (`terminate`).
- Fila de Ligações: "Ligar" on a reserved lead starts the Arqos call for the lead's conversation (`displayId`); remove the `tel:` dialer path; failure shows "Não foi possível ligar por esta inbox.". Spec for the pure part of `leadCall.ts`.
- Leftovers from the last review: (a) cold-start duplicate "outra conta" toast — ignore a re-adoption whose system uuid was just ended, with test; (b) add tests: delayed system end survives logout/unmount/reset; decline during the wait sends exactly one `pass` with the right arguments.
- Docs: test guide for outbound in the stage-1/2 style (pt-BR, numbered, expected result, table): call a number that already granted permission; a number that has not (permission request arrives on the customer's WhatsApp, approve, call again; deny); customer declines; customer does not answer (60 s); broker hangs up while ringing and during the call; inbound call arriving while dialing; from the queue. State that the timer may start before the customer answers. Update status sections. No secrets, numbers, names.

- [ ] Specs first for selectors/pure parts; implement; gates; one commit per bullet group.
