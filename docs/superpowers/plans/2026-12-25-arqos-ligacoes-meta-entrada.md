# Arqos inbound Meta calls (app open) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A broker answers, inside the app and with the app open, a WhatsApp call that reaches an Arqos inbox whose calling provider is Meta.

**Architecture:** An Arqos adapter (`src/services/voice/arqos/` + `src/store/call/arqos*`) translates the Arqos server's call routes and `whatsapp_call.*` realtime events onto upstream's call store (`src/store/call`), WebRTC engine (`src/services/voice/webrtcEngine.ts`) and native call bridge. Upstream files only receive one-line delegations keyed on `LiveCall.backend === 'arqos'`.

**Tech Stack:** React Native 0.86 / Expo 57, TypeScript, Redux Toolkit, Jest (pure-function and reducer specs; no RN testing library), react-native-webrtc through the existing engine.

**Spec:** `docs/superpowers/specs/2026-12-25-arqos-ligacoes-meta-entrada-design.md` (Portuguese; binding). Server contract evidence: `/home/fokc/dev/cw-arqos` at tag `v4.20.2-arqos7.27.4`, read-only through `git -C /home/fokc/dev/cw-arqos show v4.20.2-arqos7.27.4:<path>` (never its working tree): `app/controllers/api/v1/accounts/arqos_whatsapp_calls_controller.rb`, `app/services/whatsapp_calling/*`, `app/views/api/v1/models/_inbox.json.jbuilder:135-156`, web client `app/javascript/dashboard/composables/useWhatsappCall.js`.

## Global Constraints

- JavaScript/TypeScript only: no change under `modules/`, `android/`, `ios/`, `app.config.ts`, `package.json`, lockfile or any plugin. It must load through Metro into the existing development build.
- No server change; no request to the server from tests.
- `getVoiceCallProvider` (`src/utils/inboxUtils.ts`) keeps returning nothing for Arqos inboxes: upstream's VoIP token registration, ringing sync and call button must stay off for them.
- Upstream-owned files get minimal hunks (a delegation, a guard, an optional field); Arqos logic lives in Arqos-owned files.
- Arqos call requests use `skipGlobalErrorHandler` and handle their own errors; a 401 classified as session by `classifyUnauthorized` still logs out (already done by the interceptor).
- Native provider value stays `VOICE_CALL_PROVIDERS.WHATSAPP` for these calls (the native module compares against it).
- Every new user-visible text has `en` and `pt_BR` keys (`src/i18n/specs/ptBRCoverage.spec.ts` must pass). Exact pt_BR copy: "Passar", "Recusar", "Esta ligação já foi atendida ou passou para outro corretor.", "Não foi possível conectar a ligação.".
- Gates after every task: `pnpm test` all suites, `pnpm exec tsc --noEmit` 0 errors, `pnpm lint` 0 problems.
- Commits end with `Co-Authored-By: <model name> <noreply@anthropic.com>`; no model name anywhere else. Never amend, rebase, push; no EAS; no credentials.
- A Metro dev server runs from this checkout for the owner's phone: never start/stop it or clear caches.

## Review Focus

1. A second `whatsapp_call.incoming` for the same `call_id` (the roulette re-rings, or `pending` returns what the socket already delivered) must not create a duplicate call or reset an answered one.
2. `whatsapp_call.withdrawn`/`terminated` arriving while the answer is in flight (after the tap, before `pre_accept` returns) must end in a clean state: no stuck "joining", no orphan WebRTC session, no native call left ringing.
3. The ring deadline expiring at the same moment the user taps Answer: either the answer proceeds or the call is removed — never both a removed call and a live audio session.
4. A conversation update for a conversation assigned to another agent while an Arqos call for it rings for this user must not remove the call (roulette case).
5. An inbox with provider `wzz`, or a Meta event without `sdp`, or with `ring_seconds <= 0`, never rings.

---

### Task 1: Contract layer — types, inbox rule, event mapping, HTTP service, error classes

**Files:**
- Create: `src/services/voice/arqos/arqosCallTypes.ts`, `src/services/voice/arqos/arqosCallService.ts`, `src/services/voice/arqos/arqosCallMapping.ts`, `src/services/voice/arqos/arqosCallErrors.ts`
- Modify: `src/store/call/callTypes.ts` (two optional fields), `src/types/Inbox.ts` (or wherever `Inbox` is typed: optional `callingEnabled`, `whatsappCallingConfig`), `src/store/attendance/attendanceRules.ts` only if the inbox helper pattern there is the natural home — otherwise keep the rule in `arqosCallMapping.ts`
- Test: `src/services/voice/arqos/specs/arqosCallMapping.spec.ts`, `arqosCallErrors.spec.ts`, `arqosCallService.spec.ts` (mocking `apiService`, as `ligacaoService` specs do)

**Interfaces:**
- Produces:
  - `LiveCall.backend?: 'arqos'` and `LiveCall.ringExpiresAt?: number` (ms epoch).
  - `type ArqosIncomingEvent = { call_id: string; sdp?: string; from?: string; conversation_id: number; inbox_id: number; account_id: number; contact_name?: string; provider?: string; ring_seconds?: number }`; `ArqosWithdrawnEvent = { call_id; conversation_id; account_id }`; `ArqosTerminatedEvent = { call_id; status?; duration?; conversation_id; account_id }`; `ArqosPendingCall = ArqosIncomingEvent & { direction?: string }`.
  - `hasArqosMetaCalling(inbox: Inbox | undefined): boolean` — `callingEnabled === true && whatsappCallingConfig?.provider === 'meta'`.
  - `arqosIncomingToCall(event: ArqosIncomingEvent | ArqosPendingCall, now: number): LiveCallInput | null` — null unless provider is `meta`, `sdp` is a non-empty string, `ring_seconds > 0`, and (when present) `direction === 'inbound'`. Result: `callSid = call_id`, no `callId`, `backend: 'arqos'`, `provider: VOICE_CALL_PROVIDERS.WHATSAPP`, `callDirection: 'inbound'`, `inboxId`, `accountId`, `sdpOffer`, `caller: { name: contact_name, phone: from }`, `ringExpiresAt = now + ring_seconds * 1000`. `conversationId` is NOT set from the event (the event carries the display id; upstream's field is the database id) — keep the display id in a new optional `LiveCall.conversationDisplayId?: number`.
  - `ArqosCallService.pending(): Promise<ArqosPendingCall[]>`, `.preAccept(inboxId, callId, sdp)`, `.accept(inboxId, callId)`, `.pass(inboxId, callId)`, `.terminate(inboxId, callId)` — routes from the spec, all with `skipGlobalErrorHandler`.
  - `classifyArqosCallError(error: unknown): 'gone' | 'forbidden' | 'session' | 'failed'` — 409/404 → `gone`; 401 by `classifyUnauthorized` → `forbidden` or `session`; 403 → `forbidden`; anything else (500, network) → `failed`.

- [ ] **Step 1:** Write the failing specs: mapping accepts a full Meta event and rejects each invalid class (provider `wzz`, missing/empty `sdp`, `ring_seconds` 0 and negative, `direction: 'outbound'`); `ringExpiresAt` arithmetic; `hasArqosMetaCalling` truth table (enabled+meta, enabled+wzz, disabled+meta, no config, undefined inbox); error classes for 409, 404, 401 refusal body, 401 session body, 403, 500, no response; service calls the exact URLs/bodies with `skipGlobalErrorHandler`.
- [ ] **Step 2:** Run them: `pnpm test src/services/voice/arqos` — expected FAIL (modules missing).
- [ ] **Step 3:** Implement the four files and the type additions.
- [ ] **Step 4:** Run the specs (PASS) and the three gates.
- [ ] **Step 5:** Commit: `feat(arqos-calls): contract layer for Meta calls on Arqos inboxes`.

### Task 2: Call flow — realtime events, join/pass/end, connected hook, ring deadline, roulette protection

**Files:**
- Create: `src/store/call/arqosCallActions.ts` (thunks), `src/store/call/arqosCallEvents.ts` (pure decisions for the three events)
- Modify: `src/services/voice/webrtcEngine.ts` (export `setWebrtcConnectedHandler(handler: (() => void) | null)`, called once when the peer connection first reaches connected — mirror `setWebrtcConnectionLostHandler`), `src/store/call/callActions.ts` (first lines of `joinCall`, `rejectIncomingCall`, `endCall`: `if (call?.backend === 'arqos') return dispatch(arqos…)`), `src/utils/actionCable.ts` (three event registrations delegating to the Arqos handlers; `syncCallVisibility` skips calls with `backend === 'arqos'` — do it inside `callsHiddenByConversationUpdate` in `src/utils/voiceCallRouting.ts` if that is the smaller hunk), the ring-timeout hook under `src/screens/call/hooks` (use `ringExpiresAt` when present), and the "call not in store" fallbacks in `src/services/voice/systemCall.ts`/`callSessionCore.ts` only if an Arqos call can reach them.
- Test: `src/store/call/specs/arqosCallEvents.spec.ts`, `arqosCallActions.spec.ts`, additions to the existing `voiceCallRouting` and call-slice specs.

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces:
  - `arqosCallEvents.onIncoming(state, event, now): { action: 'add'; call: LiveCallInput } | { action: 'refresh'; callSid; ringExpiresAt } | { action: 'ignore' }` — `refresh` when a ringing, not-yet-joined call with that `call_id` exists (only the deadline moves); `ignore` when the call is active/joining or was dismissed, or the mapping returns null.
  - `onWithdrawn(state, event)` / `onTerminated(state, event)`: `{ action: 'remove'; callSid } | { action: 'end-local'; callSid } | { action: 'ignore' }` — `withdrawn` removes only a ringing call that is not being joined and not active; `terminated` removes a ringing call and ends the local session of an active/joining one.
  - `arqosCallActions.join(callSid)`, `.pass(callSid)`, `.end(callSid?)`, `.expire(callSid)` thunks returning the same result shapes as the upstream thunks they stand in for (`JoinCallResult` for join).
- Join sequence (binding): ensure microphone → `webrtcEngine.createAnswer(call.sdpOffer, call.iceServers)` → `ArqosCallService.preAccept` → mark the call active in the store exactly the way upstream's WhatsApp join does (same reducers/native reporting; read `joinCall`'s WhatsApp branch and follow it) → on the engine's connected signal, `ArqosCallService.accept` once (errors logged, not shown: the server swallows Meta errors there too).
- Failure handling (binding): `gone` → tear down the local session, remove the call, toast `CALLS.ARQOS.GONE`; `forbidden` → same with `ERRORS.NOT_ALLOWED`; `failed` after `preAccept` succeeded, or a WebRTC failure → tear down, `ArqosCallService.terminate` (errors swallowed), toast `CALLS.ARQOS.CONNECT_FAILED`; `failed` on `preAccept` itself → tear down, toast, no terminate (the call was never claimed); `session` → nothing extra (interceptor logs out). If the call was removed from the store while the answer was being created (withdrawn/terminated/expired), abandon before `preAccept` and tear down — use the engine's existing abandon mechanism (`ConnectAbandonedError`/`pendingJoins`) rather than a new one.
- `pass`: `ArqosCallService.pass`, remove the call whatever the HTTP outcome (the turn is over for this user either way). `end`: `ArqosCallService.terminate` with errors swallowed (500 when the contact hung up first), then upstream's local teardown. `expire`: remove a still-ringing, not-joining call when `ringExpiresAt` passes; no server call.
- Arqos events are NOT gated by `selectCurrentUserReceivesCalls` (the server rings an offline assignee).

- [ ] **Step 1:** Write failing specs for the pure decisions, including the five Review Focus cases (duplicate incoming → `refresh`/`ignore`; withdrawn while joining → `ignore`, terminated while joining → `end-local`; expiry while joining → no removal; conversation update of another assignee keeps an Arqos call; invalid events ignored).
- [ ] **Step 2:** Write failing specs for the thunks with `ArqosCallService`, `webrtcEngine` and the native bridge mocked: happy path order (createAnswer → preAccept → active → connected → accept once); each failure class; abandon when the call disappears mid-answer; `pass` and `end` semantics.
- [ ] **Step 3:** Run: expected FAIL.
- [ ] **Step 4:** Implement the engine hook, the pure decisions, the thunks, the delegations and the event registrations.
- [ ] **Step 5:** Run the specs (PASS) and the three gates. Confirm by grep that no upstream call endpoint (`whatsapp_calls/:id/accept`, `/conference`, `calls?status=ringing`) can be reached with an Arqos call: list each guard in the report.
- [ ] **Step 6:** Commit: `feat(arqos-calls): answer, pass and end Meta calls through the upstream call store`.

### Task 3: Recovery, permission ahead of time, UI wording

**Files:**
- Create: `src/hooks/arqosCallSync.ts` (registration, in the style of `src/hooks/profileRefresh.ts`), `src/store/call/arqosCallSync.ts` (pure reconcile + thunk)
- Modify: `src/navigation/tabs/Tabs.tsx` (register the hook), `src/screens/call/components/IncomingCallActions.tsx` (red button label), `src/screens/call/components/CallControlsTray.tsx` (hide hold for Arqos calls), `src/screens/call/components/GoToConversationButton.tsx` (only when the conversation is in the store), the microphone-readiness code (`callReadiness.ts` — find it) so users with an Arqos Meta inbox are asked for the microphone at startup, `src/i18n/en.json`, `src/i18n/pt_BR.json`.
- Test: `src/store/call/specs/arqosCallSync.spec.ts`, a spec for the label rule, additions to the readiness spec.

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `reconcileArqosPending(state, pending: ArqosPendingCall[], now): { add: LiveCallInput[]; remove: string[] }` — add valid pending calls not in the store and not dismissed; remove Arqos calls that are ringing, not joining, not active and absent from `pending`.
  - `arqosCallActions.syncPending()` thunk: only when the user has at least one inbox with `hasArqosMetaCalling`; errors silent.
  - Hook: runs `syncPending` on mount, on app foreground and on ActionCable reconnect (use the connector's existing reconnect/connected callback), and every 3 s while at least one Arqos call is ringing (timer started/stopped by a store subscription or selector; no timer when nothing rings).
  - `arqosDeclineLabelKey(call, conversation | undefined, userId): 'CALLS.ARQOS.DECLINE' | 'CALLS.ARQOS.PASS'` — `DECLINE` ("Recusar") only when the conversation is known and its assignee is this user; `PASS` ("Passar") otherwise. The conversation is looked up by `conversationDisplayId`.
- The red button always dispatches upstream's reject action (which Task 2 delegates to `pass`).

- [ ] **Step 1:** Failing specs: reconcile (adds, removals, keeps joining/active, ignores dismissed, no duplicates), label rule (assignee me / other / none / unknown conversation), readiness (Arqos Meta inbox triggers the microphone request; upstream's VoIP registration still off for it).
- [ ] **Step 2:** Run: expected FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Specs PASS; three gates.
- [ ] **Step 5:** Commit: `feat(arqos-calls): recover ringing calls, ask for the microphone early and word the decline button`.

### Task 4: Test guide for the device

**Files:**
- Modify: `docs/arqos/fase5-ligacoes-apos-upstream.md` (mark what stage 1 delivered; keep the rest), `docs/arqos/desenvolvimento.md` (a short "Ligações pela Meta: teste no aparelho" section).

- [ ] **Step 1:** In plain Brazilian Portuguese for a non-programmer: preconditions (user is a member of the Meta inbox; microphone allowed; web panel closed; a conversation of a phone he controls assigned to him), the exact test steps and what to observe at each (rings within ~2 s; answer; audio both ways; mute; speaker; hang up from the app; hang up from the caller; let it ring out; "Recusar" on his own conversation; one run on mobile data), the warning that not answering within 15 s rings real brokers, and what to send back if something fails (time of the call and what the screen showed).
- [ ] **Step 2:** Gates; commit: `docs(arqos): device test guide for inbound Meta calls`.
