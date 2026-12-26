# Arqos Meta calls with the app closed — Implementation Plan (app side)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** A phone with the Arqos app closed rings, answers and declines (passes) a Meta WhatsApp call announced by a call push from the Arqos server.

**Architecture:** The server sends the push format upstream's native module already understands, plus `backend: "arqos"`, `ring_seconds`, `conversation_display_id`. Native passes those through to JS and rings for `ring_seconds`. JS registers the VoIP token for Meta-calling users, completes a system-reported Arqos call from `GET whatsapp_calls/pending`, and routes answer/decline through the stage-1 Arqos adapter.

**Tech Stack:** React Native 0.86 / Expo 57, TypeScript, Redux Toolkit, Jest; Swift (CallKit/PushKit) and Kotlin (FCM/Telecom) in `modules/chatwoot-calls`.

**Spec:** `docs/superpowers/specs/2026-12-26-arqos-ligacoes-meta-app-fechado-design.md` (binding; its "Contrato entre servidor e app" section has the exact field names). Stage 1: `docs/superpowers/specs/2026-12-25-arqos-ligacoes-meta-entrada-design.md`.

## Global Constraints

- Arqos call never reaches an upstream endpoint (`CallService.*`): answer = stage-1 `arqosCallActions.join`, decline/timeout = `pass`, end = `terminate` only after a claim.
- No behavior or traffic change for users without a Meta-calling inbox (`hasArqosMetaCalling`) or for upstream voice users; `getVoiceCallProvider` stays untouched; upstream's VoIP registration condition keeps working for upstream inboxes.
- Push fields exactly as in the spec: `type`, `call_id`, `provider`, `backend`, `caller{name,phone}`, `inbox_name`, `inbox_id`, `account_id`, `conversation_display_id`, `ring_seconds`; cancel adds `reason` (`missed` | `in-progress` | `completed`).
- Native hunks minimal and neutral when the new fields are absent (upstream pushes behave exactly as today, 60 s).
- No change to `app.config.ts`, entitlements, `package.json`. No secrets, phone numbers or SDP in logs.
- User-visible copy in pt-BR: "Esta ligação já foi atendida ou passou para outro corretor."
- Native code cannot be compiled on this machine: Swift/Kotlin changes must be small, typed carefully and self-reviewed line by line; say so in the report.
- A Metro dev server runs from the checkout: do not start/stop it.

## Review Focus

- Answer tapped on the system screen before `pending` returns (cold start): must wait for it, never join through upstream's path, never throw "Call has no inbox".
- System-reported call absent from `pending` (turn passed, already answered): system call UI is ended, notice shown, nothing sent to the server.
- Cancel push / `withdrawn` arriving while the `pending` lookup or the join is in flight.
- Same call arriving twice: push (native) and socket `incoming`, in either order — one call in the store, one ring.
- Signed-in user without Meta inbox, or upstream voice user, receiving an upstream push: unchanged.

---

### Task 1: VoIP token registration for Meta-calling users

**Files:** Modify `src/screens/call/hooks/useVoipTokenRegistration.ts`, `src/store/settings/settingsActions.ts` (+ its payload type); new selector in `src/store/call/arqosCallSelectors.ts` if needed; specs next to each.

**Interfaces — Produces:** `saveVoipToken` payload gains `subscription_attributes.app_id` (the running app's bundle id, read the same way the existing `fcm` registration reads it). Registration runs when `(upstream condition) || (user has an inbox with hasArqosMetaCalling)`; the Arqos branch does not depend on `supportsVoipPush(serverVersion)`.

- [ ] Failing specs: Arqos-only user registers the token with `app_id`; upstream-only user registers as before (now also with `app_id`); user with neither registers nothing; `arqosInboxKeepsUpstreamOff.spec` still passes for upstream's ringing sync (update only the VoIP-registration expectation, and say so).
- [ ] Implement; run specs; commit.

### Task 2: Native pass-through and ring time

**Files:** `modules/chatwoot-calls/ios/CallKitManager.swift`, `modules/chatwoot-calls/android/src/main/java/com/chatwoot/calls/CallNotification*.kt` / `CallMessagingService.kt` and whatever carries the call payload to JS; TS types of the native events in `src/services/voice/chatwootCalls*.ts`.

**Interfaces — Produces:** the JS payload of a system call (`SystemCall` / `onIncomingCall`, pending calls list, Android pending action/remembered ring data) gains optional `backend?: string`, `ringSeconds?: number`, `conversationDisplayId?: number`, read from push keys `backend`, `ring_seconds`, `conversation_display_id` (numbers may arrive as strings on Android). Ring timeout = `ring_seconds` when present and > 0, else the existing 60 s. User-visible native strings: "Unknown caller" → "Contato desconhecido", fallback name "Chatwoot" → "Arqos Atendimento", plus any other hardcoded English text the user can see on the ring surfaces (list them in the report; keep action identifiers and channel ids unchanged).

- [ ] TS: extend the types; spec for any JS-side mapping function touched.
- [ ] Swift and Kotlin changes; no compiler here — re-read each hunk against the surrounding code; list every changed line range in the report.
- [ ] `tsc`, lint, full Jest; commit.

### Task 3: Adopt, answer and decline a system-reported Arqos call

**Files:** new `src/store/call/arqosSystemCall.ts` (+ spec); minimal hunks in `src/services/voice/systemCall.ts` and `src/services/voice/callSessionCore.ts`; reuse `src/store/call/arqosCallSync.ts`, `arqosCallHandlers.ts`, `arqosCallActions.ts`.

**Interfaces — Consumes:** Task 2's `backend`/`ringSeconds`/`conversationDisplayId` on the system call; stage 1's `arqosCallSync.syncPending(store)`, `arqosCallHandlers.incoming`, `arqosCallActions.join/pass`, `ArqosCallService.pending()`.

**Produces:**
- `isArqosSystemCall(state, system): boolean` — `system.backend === 'arqos'`, or (no numeric `callId`, provider whatsapp, and the call's account has an inbox with `hasArqosMetaCalling`) so builds without Task 2's native change still work.
- `arqosSystemCall.adopt(store, system): Promise<'ready' | 'gone'>` — adds a placeholder call marked `backend: 'arqos'` (so no upstream path can take it), triggers a `pending` fetch for the call's account, completes the call (SDP offer, `ringExpiresAt`, display id) through the same code as stage-1 recovery; `'gone'` when a successful `pending` response does not list it. One retry after 1 s on a failed request.
- Answer (`startJoin`, iOS adopted-answered path, Android `applyPendingCallAction`) for an Arqos system call awaits `adopt` then calls the stage-1 join; `'gone'` → end the system call UI, drop the call, toast `CONVERSATION.CALLS.ARQOS.GONE`.
- Decline of an Arqos system call (iOS `declineUnadopted` and adopted decline; Android pending decline action) → `ArqosCallService.pass` (needs `inboxId`, `callSid`, `accountId` from the system payload; no lookup needed).
- If the account in the push is not the active one: do not switch accounts; treat as `'gone'` for answer, and still send `pass` on decline.

- [ ] Failing specs with real reducers (style of `arqosCallActions.spec`): the five Review Focus cases; answer-before-pending resolves into exactly one `preAccept`; `gone` sends nothing; decline sends `pass` and no `CallService` call; socket `incoming` after adoption merges into the same call.
- [ ] Implement; run specs + full gates; commit.

### Task 4: Test guide

**Files:** `docs/arqos/desenvolvimento.md`, `docs/arqos/fase5-ligacoes-apos-upstream.md`.

- [ ] Add, in the stage-1 guide's style (pt-BR, numbered, "o que deve acontecer", result table): prerequisites (server version with call push published, APNs values registered, new build installed — `preview` profile recommended — and the app opened once after install so the token registers); tests with the app in background, killed, and phone locked: ring, answer, audio, decline, caller gives up, answered on desktop stops the phone, time from tap to audio; same production safety rules as stage 1. Update the status sections. No secrets, numbers or names. Commit.
