# Alternate call line (secondary provider) in the app — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an agent call a lead through the inbox's alternate line when the server offers it, and answer calls that arrive on that line, without changing anything for inboxes that have no alternate line.

**Architecture:** The server decides when the alternate is offered: the app sends `supports_alternate: true` on `connect` and shows a dialog only when the answer carries `alternate`. Every call carries a `line` (`primary` | `secondary`); converter state, ICE config and call permission become per line. The dialog is opened after the failed placement has fully settled, from a host mounted beside the call screen, and a choice starts a new placement through the normal entry point.

**Tech Stack:** React Native / Expo, TypeScript, Redux Toolkit, Jest, pnpm.

**Spec:** `docs/superpowers/specs/2026-12-27-arqos-provedor-secundario-design.md`. Contract in force: section 4 of the server's design, copied below under "Contract". Texts: `docs/arqos/contratos/provedor-secundario-textos.md` (exact copy, pt-BR and en).

## Global Constraints

- An inbox without `secondary` (or a server that ignores the new fields) behaves exactly as today: same requests apart from the two added body fields, same notices. Existing specs change only where they assert an exact `connect` body or a key format this plan changes.
- Never dial twice for one tap; never send a permission request to the lead unless the agent chose it (or the server says it already did); closing a dialog sends nothing.
- The alternate is used only after the agent chooses it in a dialog. The first `connect` of a tap is always `line: 'primary'`.
- A dialog appears only when the server's answer carries `alternate`; the app never infers it from the inbox configuration.
- `connect` is never retried by the app.
- Absent `line` anywhere (old server, old event) means `primary`.
- Keys that exist today keep their format for the primary line (`accountId:inboxId`, `accountId:conversationDisplayId`); the secondary adds the suffix `:secondary`.
- Never Google STUN for wzz; TURN credentials never in Redux or logs; logs carry the step and the call id only; never log a raw axios error.
- Texts come from the texts file verbatim. Notice rule: known `code` → the app's text; unknown `code` → the server's `error` (non-blank string up to 200 characters, JSON body); neither → today's generic notice.
- Meta-only and wzz-only behaviour already shipped (network-change reconnect, pickup event, push, `device_id`) must keep working for both lines.
- No change under `modules/`, `patches/`, `app.config.ts`, `package.json`.

## Contract (server, additions only)

- Inbox: `whatsapp_calling_config` gains `rtc_bridge`, `offer_alternate`, `secondary: { provider: 'meta' | 'wzz', enabled, rtc_bridge } | null` (camelCased by `transformInbox`).
- `GET inboxes/:id/whatsapp_calls/rtc_config?line=secondary`; without `line`, primary.
- `POST conversations/:id/whatsapp_calls/connect` body `{ line, device_id, sdp, supports_alternate }` (`sdp` only when the chosen line is Meta).
  - 200: `call_id, conversation_id, inbox_id, line, provider, pickup_event`.
  - 202: `permission_required, permission_requested, code: "permission_required", line, provider, conversation_id, inbox_id, alternate`. `alternate: { line, provider }` → nothing was sent to the lead. `alternate: null` → the server already tried to send the request; `permission_requested: false` means that sending failed.
  - Failure: `error, code, dialed, line, alternate`. 422: `line_token_invalid`, `line_disconnected` (alternate if an active one exists), `provider_unreachable` (alternate only if it is Meta), `dial_unconfirmed` (`dialed: null`, may have dialed), `call_in_progress`, `calls_disabled`, `line_changed`, `provider_error`. 503: `lines_busy`. `alternate` never comes on a call through the alternate.
- `POST conversations/:id/whatsapp_calls/request_permission` body `{ line }`. 200: `permission_requested: true, line, permission_status: 'requested' | 'approved'`. 422 codes: `permission_rate_limited`, `permission_request_failed`, `line_changed`.
- Events: `whatsapp_call.permission_update` gains `line`, `provider`. `whatsapp_call.incoming` and `whatsapp_calls/pending` items gain `line`; their `provider` is that of the call's line. Push unchanged. `accept`, `pre_accept`, `pass`, `terminate`, `status`, `rtc_offer` unchanged (`inbox_id` + `call_id`).

## Rulings

- R1. A 202 from an old server (no `alternate` key, no `permission_requested`) is treated as today: waiting state + today's "requested" notice.
- R2. `dial_unconfirmed` starts today's lookup-and-terminate (the call may exist); `lines_busy` and every failure with `dialed: false` start no lookup and free the redial at once.
- R3. `line_changed`: reload the inboxes (`inboxActions.fetchInboxes()`), then show its notice; no automatic redial.
- R4. Response `line` different from the one asked (server ignored `line`): end that call with `terminate` and show the generic failure, as `other_provider` does today.
- R5. The call button's permission state (`waiting` / `approved`) reads the primary line only; the alternate has no button state.
- R6. `canCallThroughInbox` stays about the primary line. Ringing preparation (VoIP token, full-screen prompt, pending sync, converter probing) considers both lines.
- R7. A call the app lost and finds answered (`closeUnadopted`): use the call's `media` when known; otherwise try the wzz path when any line of the inbox is wzz.
- R8. Failure of a Meta line for a reason other than permission: notice only (Felipe has not answered; the server offers no alternate there, so the app follows the server anyway).
- R9. After "Ask for permission" answers `approved`, the app dials the primary line at once (one new placement).

## Review Focus

1. Double tap or a second tap while a dialog is open: one dialog, one placement.
2. The dialog is open and a call arrives, or the user logs out, or the app goes to background: the dialog closes and nothing is sent.
3. Box 1 → box 2 on iOS: the second modal is presented only after the first has fully closed (see the attendance flow host for the same problem).
4. Two inboxes, one line's "no converter" must not answer for the other line for 2 hours.
5. An incoming wzz call on the secondary line of a Meta inbox rings and is answered through the converter of the secondary line; its network-change reconnect asks `rtc_config` with that line.

---

### Task 1: Contract layer (types, service, error reading)

**Files:** `src/services/voice/arqos/arqosCallTypes.ts`, `arqosCallService.ts`, `arqosCallErrors.ts`, `src/types/Inbox.ts`; specs beside them.

**Interfaces — Produces:**
- `export type CallLine = 'primary' | 'secondary'`; `export type LineProvider = 'meta' | 'wzz'`; `export type AlternateOffer = { line: CallLine; provider: LineProvider }`.
- Inbox type: `whatsappCallingConfig` gains `rtcBridge?`, `offerAlternate?`, `secondary?: { provider?: string; enabled?: boolean; rtcBridge?: boolean } | null`.
- `ArqosCallService.connect(conversationDisplayId, { sdp?, line, accountId })` replaces `connect` and `connectRtc` for callers (keep thin wrappers if that keeps old specs unmodified): always sends `line`, `supports_alternate: true`, `device_id` when readable, `sdp` when given.
- `ArqosConnectResult`: `ringing` gains `line: CallLine` and `provider: LineProvider`; `permission_required` becomes `{ kind, inboxId, line, requested: boolean, alternate: AlternateOffer | null }` (`requested`: R1 → true when the server did not say); `other_provider` also covers R4.
- `ArqosCallService.rtcConfig(inboxId, accountId, line?)`: `params: { line: 'secondary' }` only for the secondary; cache key per Global Constraints; the 2 h "no converter" memory is per line.
- `ArqosCallService.requestPermission(conversationDisplayId, line, accountId): Promise<'requested' | 'approved'>`.
- `arqosCallErrors`: `connectFailure(error): { code?: string; dialed: boolean | null; alternate: AlternateOffer | null; text?: string }` (reads a JSON body only; `alternate` validated: line and provider must be known values); `permissionFailure(error): { code?: string; text?: string }`.

- [ ] Failing tests: exact bodies and params for each call above (primary and secondary; device id unreadable); 200/202 mappings including the old-server shapes; `connectFailure` for each code of the contract, for an HTML body, for a malformed `alternate`; rtcConfig cache: secondary "disabled" does not answer for the primary and vice versa.
- [ ] Implement; gates; commit.

### Task 2: Lines through configuration, converter and incoming calls

**Files:** `src/services/voice/arqos/arqosCallMapping.ts`, `src/store/call/callTypes.ts`, `arqosConverterSlice.ts`, `arqosConverter.ts`, `arqosCallSelectors.ts`, `arqosCallEvents.ts`, `arqosCallHandlers.ts`, `arqosCallLookup.ts`, `arqosSystemCall.ts`, `arqosWzzInbound.ts`, `arqosWzzReconnect.ts`, `arqosWzzOutbound.ts` (only `createWzzOffer`'s `rtcConfig` call), `src/hooks/arqosCallSync.ts`; specs.

**Interfaces — Consumes:** Task 1. **Produces:**
- `lineProvider(inbox, line): LineProvider | null` (null when the line does not exist or is not enabled; primary follows today's rule) and `inboxLines(inbox): CallLine[]` in `arqosCallMapping.ts`. `hasArqosCalling` / `hasArqosWzzCalling` / `hasArqosMetaCalling` keep their meaning for the PRIMARY line; add `hasAnyArqosCalling(inbox)` and `hasAnyWzzLine(inbox)` for R6/R7 and switch the R6 callers to them.
- `LiveCall.line?: CallLine` (absent = primary), set by `arqosIncomingToCall` from the event and merged from the pending item for push placeholders.
- Converter: `converterKnown({ accountId, inboxId, line?, enabled })`, `selectHasConverter(state, inboxId?, accountId?, line?)`, `ensureConverter(store, { inboxId, accountId?, line? })`; `probeConverters` probes every wzz line of every inbox; `src/hooks/arqosCallSync.ts` tracks probes per inbox + line.
- `WzzWatchOptions.call` gains `line?`; inbound passes the call's line to `rtcConfig` and to the watch; `createWzzOffer(inboxId, accountId, options & { line? })`.

- [ ] Failing tests: Review Focus 4 and 5 (event with `line: 'secondary'`, `provider: 'wzz'` on a Meta inbox → `ensureConverter` and `rtcConfig` with the secondary; reconnect asks with the secondary); push placeholder gets its line from pending; R7; an inbox whose only wzz line is the secondary gets probed and prepares ringing; no `secondary` → every existing assertion unchanged.
- [ ] Implement; gates; commit.

### Task 3: Call permission per line

**Files:** `src/store/call/arqosPermissionSlice.ts`, `arqosOutboundActions.ts` (only `applyPermissionUpdate` and the clear on ringing), `arqosCallButton.ts`, types; specs.

**Produces:** `Target` gains `line?: CallLine`; `permissionRequested/Updated/Cleared` and `selectArqosCallPermission(state, accountId, conversationDisplayId, line?)` use the per-line key; `applyPermissionUpdate` reads the event's `line` (absent = primary) and shows the approved/denied notices as today; the button follows R5.

- [ ] Failing tests: an update for the secondary does not change the primary's state nor the button; an update without `line` behaves as today; ringing clears the permission of that call's line.
- [ ] Implement; gates; commit.

### Task 4: Placing a call through a line, and what the answer means

**Files:** `src/store/call/arqosOutboundActions.ts`, `arqosWzzOutbound.ts`, `arqosOutboundEnd.ts` (only if R2 needs it), `src/utils/leadCall.ts`, i18n files; specs.

**Interfaces — Consumes:** Tasks 1–3. **Produces:**
- `StartArqosCallParams.line?: CallLine` (absent = primary). `outboundMedia`/`decideMedia` decide by `lineProvider(inbox, line)`; the "no inbox is wzz → meta" shortcut applies to the primary only.
- `StartArqosCallResult` gains two outcomes carrying data, returned by the thunk (today nobody reads the result): `{ status: 'alternate_offered', reason: 'permission_required' | 'line_token_invalid' | 'line_disconnected' | 'provider_unreachable', alternate: AlternateOffer }`; all other outcomes keep today's string values (wrap or widen the type in the least disruptive way and say which in the report).
- 202 handling: `alternate` present → release media, NO waiting state, NO toast, return `alternate_offered`; `alternate: null` and `requested: true` → today's waiting state + notice (per line); `requested: false` → notice of `permission_request_failed`, no waiting state. A 202 on a wzz line stays a failure as today.
- Failures: `connectFailure` drives the notice (Global Constraints rule) for Meta lines too; `alternate` present → `alternate_offered` with no notice; R2, R3, R4.
- `arqosOutboundActions.requestPermission({ accountId, conversationDisplayId, line })`: calls the service; `requested` → waiting state + notice; `approved` → returns `'approved'` (the caller dials, R9); failures → notice by code (`permission_rate_limited` keeps/sets the waiting state).
- i18n keys under `CONVERSATION.CALLS.ARQOS` for every `code` notice of the texts file (pt_BR and en).

- [ ] Failing tests, with the service mocked as the existing outbound specs do: each row of the contract's failure table (notice, lookup or not, redial free or not, result); 202 in its four shapes (alternate / null+true / null+false / old server); placement through `line: 'secondary'` for a wzz secondary of a Meta inbox (no SDP in connect, `rtc_offer` after, converter and watch with the secondary) and for a Meta secondary of a wzz inbox (SDP in connect); `connect` body always has `supports_alternate: true` and the line; R4; queue entry (`startLeadCall`) unchanged for the primary.
- [ ] Implement; gates; commit.

### Task 5: The dialogs

**Files (new):** `src/utils/callChoiceEvents.ts` (event bus, like `toastEvents.ts`), `src/screens/call/CallChoiceHost.tsx` + `components/CallChoiceDialog.tsx`, `src/store/call/arqosAlternateFlow.ts`; mount in `src/navigation/tabs/AppTabs.tsx` beside `InAppCallScreen`; callers `useArqosCallButton.ts`, `src/utils/leadCall.ts`; i18n; specs (flow spec + component spec).

**Behaviour:**
- `arqosAlternateFlow.run(dispatch, getState, params)`: dispatches `start`; on `alternate_offered`, waits until the placement has fully settled (no placing call, requests settled), then asks the host and acts:
  - reason `permission_required` → box 1: "ask" → `requestPermission` (then R9), "alternate" → next step, "cancel"/dismiss → nothing.
  - other reasons → box 3 with the title of that `code`: "alternate" → next step.
  - next step: alternate provider `meta` → box 2 (continue / cancel) first; then `start` with `line: 'secondary'`.
- Both entry points (header/contact button and the queue) go through `run`.
- The host shows one dialog at a time; a new request while one is open is refused (Review Focus 1); it closes with "cancel" on logout, on an incoming or placing call and when the app leaves the foreground (Review Focus 2); box 2 opens only after box 1 has fully closed (Review Focus 3).
- Dialog: bottom-sheet `Modal` in the style of `AttendanceModalShell`, title, text, stacked buttons, and for box 1 an (i) control that expands the info text (variant by `alternate.provider`); light and dark through `useTailwind()`; accessibility labels on the (i) and buttons.
- Texts verbatim from the texts file, keys under `CONVERSATION.CALLS.ARQOS`.

- [ ] Failing tests: each path above asserted by exact dispatches/requests and by absence (cancel sends nothing; "ask" never dials unless `approved`; "alternate" dials once with `line: 'secondary'`); Review Focus 1–3 at the flow/host level; component renders each box in both themes with the exact texts and expands the (i).
- [ ] Implement; gates; commit.

### Task 6: End-to-end spec and docs

**Files:** new `src/store/call/specs/arqosAlternateLineFlow.spec.ts` (real store and engine as `arqosWzzReconnectFlow.spec.ts` does, service mocked at `apiService`), `docs/arqos/desenvolvimento.md`, `docs/arqos/fase5-ligacoes-apos-upstream.md`.

- [ ] Spec: combinations meta+wzz, wzz+wzz, wzz+meta, meta+meta, no secondary, `offer_alternate` off (server sends no `alternate`), old server (ignores every new field) — from the tap to an active call or to the right notice, asserting every request body in order.
- [ ] Docs: what the stage does, the contract fields the app uses, the device test list (needs the server branch published and a test inbox with an alternate; the alternate must only be enabled in production after the phones have this build), known limits, phase 2 (messages) not built.
- [ ] Gates; commit.
