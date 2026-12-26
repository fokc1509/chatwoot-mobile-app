# Arqos ZuckZap (wzz) calls — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task.

**Goal:** A broker receives and places calls through a ZuckZap (wzz) API inbox with the app open, with two-way audio, as they already do through Meta.

**Architecture:** JS only. The server's converter turns ZuckZap audio into WebRTC, so the app reuses the existing engine. In wzz the app always creates the offer and gets the answer in the HTTP response of `rtc_offer`. The two wzz sequences live in new modules; the Meta sequences stay where they are and only branch away at one point each.

**Tech Stack:** React Native 0.86 / Expo 57, react-native-webrtc 124, TypeScript, Redux Toolkit, Jest.

**Spec:** `docs/superpowers/specs/2026-12-26-arqos-ligacoes-zuckzap-design.md` (binding). Where the "Server contract" below is more detailed, it is the final version agreed with the server team.

## Global Constraints

- Meta call behaviour must not change (existing Meta specs keep passing unmodified except those that assert "wzz is ignored").
- Failure before claim → `pass`, after → `terminate`. The claim of a wzz call is the `accept` response. An outbound call never sends `pass`.
- Never Google STUN for wzz: only the `ice_servers` of `rtc_config`.
- No native code changes: nothing under `modules/`, native projects, `patches/`, `app.config.ts` or `package.json`.
- pt-BR user strings via the existing i18n pattern (`src/i18n/pt_BR.json`), plus the same keys in `src/i18n/en.json`.
- No push/EAS/dev server/cache clearing. A Metro server may be running from this checkout: do not start or stop it.
- Never amend or rebase. Commits end with the implementer's own Co-Authored-By line.
- Gates before every commit: `pnpm test`, `pnpm exec tsc --noEmit`, `pnpm lint`.
- An Arqos call never reaches an upstream endpoint (`CallService.*`). Minimal hunks in upstream-owned files.
- Logs carry the step and the call id only: never SDP, TURN credentials, phone numbers or IP addresses. TURN credentials never enter the Redux store.
- Out of scope: new offer on network change, wzz push / closed app, PCM audio, a ZuckZap line attached to a Meta inbox.

## Server contract

Paths are relative to the account. "Unsettled" means no response, a timeout, or a 5xx other than 500 (`isUnsettledRequest`).

| Request | Success | Errors |
| --- | --- | --- |
| `GET inboxes/:inbox_id/whatsapp_calls/rtc_config` | `{ enabled, ice_servers: [{ urls, username, credential }], expires_at }`; `expires_at` in epoch seconds, 2 h ahead | `enabled: false`: ignore wzz calls of the inbox. `enabled: true` with an empty list: error |
| `POST inboxes/:inbox_id/whatsapp_calls/rtc_offer { call_id, sdp, device_id, offer_id }` | `{ call_id, sdp, offer_id }`; full answer, no trickle | Final: 404, 409, 422. Repeat with the same `offer_id`, at most twice: 502 and timeout. Server cuts at 6 s, app at 8 s |
| `POST inboxes/:inbox_id/whatsapp_calls/accept { call_id, device_id }` | `{ rtc: "active" }` or `{ rtc: "none" }` | 409 no longer ringing; 404 not this agent's turn; 422 ZuckZap error, the call already failed |
| `POST conversations/:display_id/whatsapp_calls/connect {}` (no `sdp`) | `{ call_id, conversation_id, inbox_id, provider: "wzz", pickup_event: true }` | 422 `{ error }`, a Portuguese text to show |

- **Inbound:** `whatsapp_call.incoming` (`provider: "wzz"`, `sdp: null`, `ring_seconds`) → `rtc_config` → tap on Answer → offer → `rtc_offer` → apply answer → `accept` when the connection is `connected` or 3 s after the answer was applied, whichever comes first. Before `accept` the connection is only prepared and carries no contact audio. No `pre_accept`.
- **Outbound:** `rtc_config` → offer → `connect` → `rtc_offer` → apply answer → `whatsapp_call.accepted { call_id, conversation_id, account_id }`. No 202, no `whatsapp_call.answer`, no `whatsapp_call.ringing`.
- **End:** `terminate` and `whatsapp_call.terminated`, as for Meta. The converter hangs up after 30 s without the app.
- `pending` lists wzz calls with their `provider`; entries with `direction: "outbound"` (`ring_seconds: 0`) are ignored.
- Inbox: `calling_enabled` and `whatsapp_calling_config.provider` (`meta` or `wzz`).

## Review Focus

1. An offer without a relay candidate, or a fall back to Google STUN, is never sent for wzz; Meta gathering is as before. (Task 3)
2. Every inbound failure sends the right request: `pass` before the claim, `terminate` after it, nothing when the call is already over; a lost `accept` response never leaves an answered call open unnoticed. (Task 4)
3. `rtc: "none"`: a new offer with a new `offer_id`, mute and speaker kept, ended by the user or the 20 s watchdog without a second `terminate`. (Task 4)
4. Outbound: `rtc_offer` failing, or End tapped at any await, never leaves the contact's phone ringing; a pickup that overtakes the `connect` or `rtc_offer` response is not lost. (Task 5)
5. A wzz inbox without converter behaves as today (no ring, no button), and a call withdrawn while `rtc_config` is being fetched does not ring. (Tasks 2 and 6)

## File map

| New file | Responsibility |
| --- | --- |
| `src/store/call/arqosConverterSlice.ts` | Which wzz inboxes have the converter; no credentials |
| `src/store/call/arqosConverter.ts` | Asks for it and records the answer |
| `src/store/call/arqosWzzInbound.ts` | Inbound sequence |
| `src/store/call/arqosWzzOutbound.ts` | Outbound pieces that differ from Meta |
| `src/services/voice/callStats.ts` | Pure reduction of a WebRTC stats report |
| `src/services/voice/callDebug.ts` | Dev-variant switch and last stats |

Tasks run in order. Between Tasks 2 and 5 a wzz call may ring without being answerable: do not build the branch before Task 6 is done.

---

### Task 1: Service calls and error classes

**Files:** modify `src/services/voice/arqos/arqosCallService.ts`, `arqosCallTypes.ts`, `arqosCallErrors.ts`; extend `specs/arqosCallService.spec.ts`, `specs/arqosCallErrors.spec.ts` in the same folder.

**Consumes:** `apiService`, `getSubscriptionDeviceId`, `isUnsettledRequest`, `classifyArqosCallError`, `IceServer`, `randomUUID` from `expo-crypto`.

**Produces:**

```ts
// arqosCallTypes.ts
export type ArqosRtcConfig = { enabled: false } | { enabled: true; iceServers: IceServer[] };
export type ArqosRtcState = 'active' | 'none';

// ArqosCallService: new static methods, so specs that mock the class need no change
static rtcConfig(inboxId: number, accountId?: number): Promise<ArqosRtcConfig>;
static rtcOffer(
  inboxId: number, callId: string, sdp: string, accountId?: number,
  canRetry?: () => boolean, // default: always
): Promise<string>; // the SDP answer
static acceptRtc(inboxId: number, callId: string, accountId?: number): Promise<ArqosRtcState>;
static connectRtc(conversationDisplayId: number, accountId: number): Promise<ArqosConnectResult>;
static resetRtcConfig(): void;

// arqosCallErrors.ts
export type ArqosRtcErrorKind =
  | 'gone' | 'rejected' | 'forbidden' | 'session' | 'unsettled' | 'failed';
export const classifyArqosRtcError: (error: unknown) => ArqosRtcErrorKind;
export const serverErrorText: (error: unknown) => string | undefined;
```

Rules:

- `rtcConfig` keeps the result in memory per account and inbox. Enabled: until 5 minutes before `expires_at`. Disabled: 5 minutes. Failures are not kept. Concurrent callers share one request. Timeout 8 s.
- `rtcOffer` creates one `offer_id` per invocation and repeats an unsettled request with it, at most twice and only while `canRetry()` is true. An answer with another `offer_id` or without `sdp` rejects. An unreadable device id rejects before any request, since the server needs the same id in `accept`.
- `connectRtc` posts `{}` with the 20 s timeout of `connect`. `provider: "wzz"` gives `ringing`, with `hasPickupEvent` as in `connect`; any other provider gives `other_provider`.
- `accept`, `connect` and `preAccept` do not change.
- `classifyArqosRtcError`: 404/409 `gone`; 422 `rejected`; refusal body or 403 `forbidden`; other 401 `session`; unsettled `unsettled`; the rest `failed`.
- `serverErrorText`: the trimmed `response.data.error` of a 422 when it is a non-empty string; otherwise `undefined`.

- [ ] **Step 1: Failing specs.** Assert:
  - `rtcConfig`: path, 8 s, account; mapping of `ice_servers`; one request for two concurrent calls and for a second call before expiry; a new one 5 minutes before `expires_at`, after `resetRtcConfig()`, for another account and after a failure; `enabled: true` with `[]` rejects.
  - `rtcOffer`: exact body and 8 s timeout; 502 then 200 → two posts with equal `offer_id`; three timeouts → three posts, then rejects with the last error; 404, 409, 422 and 500 → one post; `canRetry` false → one post; two invocations → two different ids; mismatched `offer_id` rejects; no device id → rejects, no post.
  - `acceptRtc`: same body as `accept`; returns `active` / `none`; a body without a known `rtc` value counts as `active`.
  - `connectRtc`: body has no `sdp` key; `ringing` with `hasPickupEvent: true`; `meta` → `other_provider`; no `call_id` rejects.
  - One row per class of `classifyArqosRtcError`; `serverErrorText` for text, blank, non-string and a 500.
- [ ] **Step 2:** Run `pnpm test src/services/voice/arqos`; the new cases fail because the functions do not exist.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Gates; commit `feat(arqos-calls): add the converter requests for ZuckZap calls`.

### Task 2: Calls with a media mode, and inboxes with a converter

**Files:** create `src/store/call/arqosConverterSlice.ts`, `arqosConverter.ts` and their specs; modify `src/store/reducers.ts`, `src/store/index.ts` (blacklist), `src/store/call/callTypes.ts`, `arqosCallEvents.ts`, `arqosCallHandlers.ts`, `arqosCallLookup.ts`, `arqosCallSync.ts`, `src/services/voice/arqos/arqosCallMapping.ts`, `src/services/voice/callSessionCore.ts` (logout only). Change the "wzz is ignored" cases in `arqosCallMapping.spec.ts`, `arqosCallEvents.spec.ts`, `arqosCallSync.spec.ts` and `src/utils/specs/actionCableArqosCalls.spec.ts`.

**Consumes:** Task 1 `ArqosCallService.rtcConfig`, `resetRtcConfig`.

**Produces:**

```ts
// callTypes.ts, on LiveCall. Absent means Meta, so Meta calls keep their exact shape.
media?: 'wzz';

// arqosCallMapping.ts (hasArqosMetaCalling stays)
export const hasArqosWzzCalling: (inbox: Inbox | undefined) => boolean;
export const hasArqosCalling: (inbox: Inbox | undefined) => boolean; // either, by configuration

// arqosConverterSlice.ts; state key `arqosConverters`: Record<inboxId, boolean>
export const converterKnown: ActionCreator<{ inboxId: number; enabled: boolean }>;
export const selectHasConverter: (state: RootState, inboxId?: number) => boolean | undefined;

// arqosConverter.ts
/** Never rejects; a failure is false and leaves the inbox unknown. */
export const ensureConverter: (
  store: Store, target: { inboxId: number; accountId?: number },
) => Promise<boolean>;
/** Asks for every wzz inbox of the selected account. Never rejects. */
export const probeConverters: (store: Store) => Promise<void>;

// arqosCallEvents.ts
export type ArqosIncomingDecision = /* existing members */ | { action: 'check-converter' };
/** The call can be answered: it has Meta's offer, or the app makes the offer. */
export const isAnswerable: (call: LiveCall | undefined) => boolean;
```

Rules:

- `arqosIncomingToCall` maps wzz without needing `sdp`, sets `media: 'wzz'` and leaves `sdpOffer` out. The other refusals (ids, ring time, direction) apply to both providers.
- `onIncoming` for wzz: dismissed, taken or invalid → `ignore`, before anything else; converter known off → `ignore`; unknown → `check-converter`; on → as for Meta.
- On `check-converter`, `arqosCallHandlers.incoming` calls `ensureConverter` and decides again with the original `now`. It adds nothing if the turn ran out, the account changed, or the call was withdrawn or terminated meanwhile; repeated events for the call share one wait.
- `reconcileArqosPending` lets `check-converter` items through to the handler. `arqosCallLookup` awaits `ensureConverter` before deciding on a wzz item.
- `isArqosPlaceholder` and the lookup's "ready" use `isAnswerable`.
- `selectHasConverter` tolerates a state without the slice: existing Meta specs build their own stores.
- The slice is not persisted and resets on logout, together with `resetRtcConfig()`.

- [ ] **Step 1: Failing specs.** Assert:
  - Mapping: wzz event and inbound pending item give `media: 'wzz'` and no `sdpOffer`; Meta output has no `media` key; outbound pending with `ring_seconds: 0` is null; Meta without `sdp` stays null.
  - Events: the four outcomes above; an existing ringing wzz call gives `refresh`; a wzz placeholder reported by the phone gives `add`.
  - Handler: unknown → config request → rings with the deadline counted from arrival; `enabled: false` or a failed request → no ring; **withdrawn, terminated, logout and account switch during the request → no ring**; two events → one request; the event after a failure asks again.
  - Lookup completes a wzz placeholder from `pending`; Meta calls in the same `pending` list are added without waiting for the converter request.
  - Slice: set, read, unknown, logout, absent slice.
- [ ] **Step 2:** Run `pnpm test src/store/call src/services/voice/arqos src/utils/specs/actionCableArqosCalls.spec.ts`; the new cases fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Gates; `git diff` of the changed specs shows only wzz cases touched; commit `feat(arqos-calls): ring ZuckZap calls of inboxes with a converter`.

### Task 3: Engine options for a relayed offer

**Files:** modify `src/services/voice/webrtcEngine.ts`, `callEngine.ts`, `callErrors.ts`; create `src/services/voice/specs/webrtcOfferOptions.spec.ts`.

**Produces:**

```ts
// webrtcEngine.ts
export type OfferOptions = { requireRelay?: boolean; iceTransportPolicy?: 'all' | 'relay' };
createOffer(iceServers?: IceServer[], options?: OfferOptions): Promise<string>;

// callEngine.ts: whatsapp.createOffer takes the same arguments
// callErrors.ts
export class RelayUnavailableError extends Error {}
```

Rules:

- With `requireRelay`: an empty or missing `iceServers` throws `RelayUnavailableError` before the microphone is requested. Gathering ends when it is complete, or once a relay candidate exists and the 1.5 s early window has passed, or at the existing 6 s cap; srflx alone never ends it. If the final local SDP has no `typ relay`, throw `RelayUnavailableError` and release the session.
- `iceTransportPolicy` reaches the `RTCPeerConnection` constructor only when given.
- Without options nothing changes: same STUN default, early exit, constructor argument, and same argument list from `callEngine` to `webrtcEngine`.

- [ ] **Step 1: Failing specs** with fake timers and a controllable `RTCPeerConnection`. Assert:
  - `requireRelay`: srflx at 0.2 s, relay at 3 s → resolves at 3 s, not at 1.5 s; relay at 0.2 s → resolves at 1.5 s; only srflx → rejects at 6 s with tracks stopped and connection closed; gathering complete without relay → rejects at once; **`[]` and `undefined` servers → reject, no `getUserMedia`, no connection**.
  - The constructor receives the given servers and nothing from Google; `iceTransportPolicy: 'relay'` is passed on.
  - Default: srflx at 0.2 s → resolves at 1.5 s; constructor argument is exactly `{ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }`.
- [ ] **Step 2:** Run `pnpm test src/services/voice`; the new cases fail, except the default ones, which describe today.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Gates; commit `feat(arqos-calls): let an offer require a relay candidate`.

### Task 4: Answering a ZuckZap call

**Files:** create `src/store/call/arqosWzzInbound.ts` and `specs/arqosWzzInbound.spec.ts`; modify `src/store/call/arqosCallActions.ts` (one branch in `join`, plus `isAnswerable` where it checks `sdpOffer` before that branch).

**Consumes:** `rtcConfig`, `rtcOffer`, `acceptRtc`, `classifyArqosRtcError` (Task 1); `media`, `isAnswerable` (Task 2); `createOffer` options (Task 3); existing `applyAnswer`, `fixAnswerSetup`, `startConnecting`, `stopConnecting`, `endIfClaimed`, `keepAudioChoices`, `callState`.

**Produces:**

```ts
// Passed in, so that this module does not import arqosCallActions back.
export type WzzJoinContext = {
  dispatch: AppDispatch;
  getState: () => RootState;
  isAbandoned: () => boolean;
  /** Tells `drop` and `releaseMedia` which engine session belongs to the call. */
  ownMedia: (session: number) => void;
  releaseMedia: () => Promise<void>;
  drop: (noticeKey?: string, reason?: SystemCallEndReason) => Promise<void>;
  request: (request: 'pass' | 'terminate', call: LiveCall) => Promise<void>;
  endIfClaimed: (call: LiveCall) => Promise<void>;
  startConnecting: (callSid: string, onTimeout: () => void) => void;
  stopConnecting: (callSid: string) => void;
  endCall: (callSid: string) => void;
};
export const answerWzzCall: (call: LiveCall, context: WzzJoinContext) => Promise<JoinCallResult>;
/** What the conversation says after an `accept` without a response: 3 tries, 3 s apart. */
export const findClaim: (
  call: LiveCall, getState: () => RootState,
) => Promise<'claimed' | 'ringing' | 'gone' | 'unknown'>;
```

`join` keeps its lock, account check, lookup, `releaseLocalCall`, `markLocalCall` and `finally`; after `markLocalCall` a call with `media: 'wzz'` goes to `answerWzzCall`. `accept` is sent once, when connected or 3 s after `applyAnswer`. On a claim: `setCallActive`, the 20 s audio watchdog if the audio is not connected, `keepAudioChoices`, status `joined`. `rtc_offer` is repeated only while the turn (`ringExpiresAt`) lasts and the call is not abandoned: this also keeps the whole answer inside iOS's 45 s limit.

| What happens | Request | Notice | Result |
| --- | --- | --- | --- |
| Microphone denied | none; rejects as Meta does | upstream's prompt | rejects |
| `rtc_config`, offer or `applyAnswer` fails; connection already failed before `accept` | `pass` | `CONNECT_FAILED` | `already_ended` |
| `rtc_offer`: 422, 500, or still unsettled after the retries | `pass` | `CONNECT_FAILED` | `already_ended` |
| `rtc_offer` or `accept`: 404 or 409 | none | `GONE` | `answered_elsewhere` |
| `rtc_offer` or `accept`: forbidden / session | none | `ERRORS.NOT_ALLOWED` / none | `already_ended` |
| `accept`: 422 (the call already failed) | none | `CONNECT_FAILED` | `already_ended` |
| `accept`: 500 | `pass` | `CONNECT_FAILED` | `already_ended` |
| `accept` unsettled → `findClaim`: `claimed` | none; goes on as `rtc: "active"` | none | `joined` |
| → `ringing` | `pass` | `CONNECT_FAILED` | `already_ended` |
| → `gone` | none | `GONE` | `answered_elsewhere` |
| → `unknown` (no try got a response) | none; the converter hangs up after 30 s | `CONNECT_FAILED` | `already_ended` |
| Given up before `accept` was sent | none here; upstream's reject passes it on | none | `already_ended` |
| Given up while `accept` is open: it succeeds / is unsettled | `terminate` / `endIfClaimed` | none | `already_ended` |
| `rtc: "active"`, connection already failed | `terminate` | `CONNECT_FAILED` | `already_ended` |
| `rtc: "none"` and the new offer fails | `terminate`, once | `CONNECT_FAILED` | already `joined` |

`rtc: "none"`: the call is active and the watchdog runs from `accept`, whatever the old connection reported. The new offer runs detached from `join`: a fresh `rtcConfig`, `createOffer`, `rtcOffer` (new `offer_id`), `applyAnswer`, then `keepAudioChoices`, because a new engine session forgets mute. After every await it stops silently if the call is no longer the active one or a newer engine session exists.

- [ ] **Step 1: Failing specs** with the real `calls` reducer, fake timers and the mocks of `arqosCallActions.spec.ts`. Assert:
  - Order of steps: `createOffer` (config servers, `requireRelay: true`), `rtcOffer`, `applyAnswer`, `acceptRtc`; `preAccept`, `createAnswer` and the Meta `accept` are never called.
  - `accept` on `connected` at 1 s; at 3 s without it; once when both happen; not before the answer is applied, even if `connected` comes early.
  - **One case per table row**, checking the requests sent, notice, result, released media and empty store (`joined` rows: call active).
  - `canRetry` is false after `ringExpiresAt` and after giving up.
  - Watchdog: 20 s from the `accept` response, not from the tap; cleared by `connected`; at 20 s one notice and one `terminate`.
  - **`rtc: "none"`**: second `rtcOffer` invocation; muted user stays muted; End during the new offer → one `terminate`, no notice; watchdog during the new offer → one `terminate`; a result that arrives afterwards does nothing.
  - `findClaim`: another agent → `gone`; `ringing` for this user until the last try → `ringing`; `in-progress` for this user → `claimed`.
  - `withdrawn` while answering changes nothing; `terminated` while answering and after the claim leaves nothing behind.
- [ ] **Step 2:** Run `pnpm test src/store/call/specs/arqosWzzInbound.spec.ts`; it fails on the missing module.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Gates; `arqosCallActions.spec.ts` passes with no diff; commit `feat(arqos-calls): answer ZuckZap calls`.

### Task 5: Calling through ZuckZap

**Files:** create `src/store/call/arqosWzzOutbound.ts` and `specs/arqosWzzOutbound.spec.ts`; modify `src/store/call/arqosOutboundActions.ts`, `src/services/voice/arqos/arqosOutbound.ts` (optional `media` in `arqosOutboundCall`, absent for Meta).

**Consumes:** `rtcConfig`, `rtcOffer`, `connectRtc`, `serverErrorText` (Task 1); `hasArqosWzzCalling`, `ensureConverter`, `selectHasConverter` (Task 2); `createOffer` options (Task 3); existing `applyOutboundAnswer`, `applyOutboundPickup`, `outboundEnd`, `startConnecting`.

**Produces:**

```ts
/** `unavailable`: a wzz inbox without converter, or an inbox that could not be identified. */
export type OutboundMedia = { kind: 'meta' } | { kind: 'wzz'; inboxId: number } | { kind: 'unavailable' };
export const outboundMedia: (
  params: StartArqosCallParams, store: Store,
) => OutboundMedia | Promise<OutboundMedia>;
export const createWzzOffer: (inboxId: number, accountId: number) => Promise<string>;
```

Rules:

- `outboundMedia` finds the inbox by `params.inboxId`, then by the conversation in the store. The Fila de Ligações gives neither for a conversation that was not loaded: only then, **and only if the account has a wzz inbox**, read `inbox_id` with `ArqosCallService.callState`. In an account without wzz inboxes the answer is always `{ kind: 'meta' }`, synchronously and without a request, so the Meta path still creates its offer first.
- `unavailable`: `OUTBOUND_FAILED`, result `failed`, and `connect` is never called. (Today such a call rings the contact and is ended at once.)
- wzz sequence: `setPlacingCall` → `rtcConfig` → offer → `connectRtc` → the existing `ring` (call in the store, 60 s ring limit, early events) → 20 s watchdog, started when `rtc_offer` is sent → `rtcOffer` → `applyOutboundAnswer`. Every await before `connect` checks for cancellation and releases the media.
- `connectRtc` refused: show `serverErrorText(error)`, or `OUTBOUND_FAILED` without one. Unsettled: `outboundEnd.lookUp`, as for Meta (0/5/15/45 s).
- `rtc_offer` fails for good: `CONNECT_FAILED` and `terminate`. It is repeated only while the call is still placed here.
- A `permission_required` result in this mode is a plain failure: no permission state, no permission notice.
- The timer starts when the audio is connected and the contact picked up (`activateWhenReady`, unchanged), with the conversation check as the fallback.

- [ ] **Step 1: Failing specs** (setup of `arqosOutboundActions.spec.ts`, with a wzz inbox and its converter on). Assert:
  - Order: `rtcConfig`, `createOffer` (`requireRelay: true`), `connectRtc`, `rtcOffer`, `applyAnswer`; `connect` and `pass` are never called (mocks that throw).
  - Connected then `accepted`, and `accepted` then connected → active only after both; **`accepted` before the `connect` response and before the `rtc_offer` response → still activates**.
  - Lost pickup event: `callState` with `in-progress` activates the call.
  - 422 with text → that text; 422 without → `OUTBOUND_FAILED`; timeout → lookup, then one `terminate` for the call found.
  - **`rtc_offer` failing, and End, `terminated` or logout during each of `rtcConfig`, offer, `connectRtc` and `rtcOffer`**: media released; if a call id exists or arrives, exactly one `terminate` (none after `terminated`); a late answer is not applied.
  - Watchdog 20 s after `rtc_offer` is sent; ring limit at 60 s → `NO_ANSWER` and `terminate`.
  - `outboundMedia`: by `inboxId`; by stored conversation; by request; failed request → `unavailable`; converter off → `unavailable` and no `connectRtc`; Meta-only account → `{ kind: 'meta' }`, not a promise, and no request.
- [ ] **Step 2:** Run `pnpm test src/store/call/specs/arqosWzzOutbound.spec.ts`; it fails on the missing module.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Gates; `arqosOutboundActions.spec.ts` passes with no diff; commit `feat(arqos-calls): place calls through ZuckZap`.

### Task 6: Which features apply to which provider

**Files:** modify `src/store/call/arqosCallSelectors.ts`, `arqosCallButton.ts`, `arqosCallSync.ts`, `arqosSystemCall.ts`, `src/hooks/arqosCallSync.ts`, `src/screens/call/utils/callReadiness.ts`, `src/screens/call/hooks/useFullScreenCallPrompt.ts`, and their specs. `useVoipTokenRegistration.ts` does not change; its spec gains a case.

**Consumes:** `hasArqosCalling`, `hasArqosWzzCalling`, `selectHasConverter`, `probeConverters` (Task 2).

**Produces:**

```ts
/** Some inbox can call in the app: through Meta, or through wzz with a converter. */
export const selectHasArqosCalling: (state: RootState) => boolean;
export const canCallThroughInbox: (state: RootState, inbox: Inbox | undefined) => boolean;
```

| Feature | Applies to |
| --- | --- |
| Call button, `pending` sync and polling, microphone at start, Android full-screen prompt | Meta, and wzz with converter |
| VoIP token registration, permission states of the button | Meta only |
| Recognizing a call reported by the phone (`isArqosSystemCall`) | Both, by configuration (`hasArqosCalling`) |

`registerArqosCallSync` probes the wzz inboxes when the account's inboxes become known, when the account changes and when the app returns to the foreground (`rtcConfig`'s cache limits the traffic). `runCallReadiness` awaits `probeConverters` before it decides. Accounts without a wzz inbox make no new request.

- [ ] **Step 1: Failing specs.** Table-driven, for Meta, wzz with converter, **wzz without converter, wzz unknown** and no calling inbox:
  - `selectArqosCallButton`: wzz with converter → `idle`, also when the conversation says `APPROVED` or `REQUESTED`; without or unknown → `hidden`; `busy` as for Meta.
  - `selectHasArqosCalling`, `syncPending` (asks or not), `runCallReadiness`, `useFullScreenCallPrompt`.
  - `useVoipTokenRegistration` with wzz and converter → no registration.
  - `registerArqosCallSync`: probes on inboxes known, account change and foreground; syncs once the converter turns out to be on; Meta-only account → no probe.
  - `isArqosSystemCall` recognizes a WhatsApp call without upstream id in a wzz inbox.
- [ ] **Step 2:** Run `pnpm test src/store/call src/hooks src/screens/call`; the new cases fail.
- [ ] **Step 3:** Implement. Then `grep -rn "MetaCalling\|MetaInbox" src` and confirm that every remaining use is Meta-only by the table above.
- [ ] **Step 4:** Gates; commit `feat(arqos-calls): show ZuckZap calling where the inbox has a converter`.

### Task 7: Lab tools in the dev variant

**Files:** create `src/services/voice/callStats.ts`, `callDebug.ts` and their specs, `src/screens/settings/components/CallDebug.tsx` and `src/screens/settings/components/specs/CallDebug.spec.tsx`; modify `src/services/voice/webrtcEngine.ts` (raw report accessor), `src/store/call/arqosWzzInbound.ts`, `arqosWzzOutbound.ts` (offer options), `src/screens/call/hooks/useMediaDebugLog.ts`, `src/screens/settings/SettingsScreen.tsx` (debug sheet), `src/i18n/pt_BR.json`, `en.json`.

**Produces:**

```ts
// callStats.ts
export type CallStats = {
  rttMs?: number; lossPercent?: number; jitterMs?: number;
  localCandidate?: string; remoteCandidate?: string; // host, srflx, prflx or relay
  protocol?: string;
};
export const toCallStats: (report: Map<string, Record<string, unknown>>) => CallStats;

// callDebug.ts; everything is inert unless getAppIdentity().isDev
export const isCallDebugAvailable: () => boolean;
export const setRelayForced: (forced: boolean) => void; // memory only, off at every start
export const isRelayForced: () => boolean;
export const wzzOfferOptions: () => OfferOptions; // requireRelay, plus the policy when forced
export const setLastCallStats: (stats: CallStats) => void;
export const getLastCallStats: () => CallStats | null;

// webrtcEngine
rawStats(): Promise<Map<string, Record<string, unknown>> | null>;
```

Rules: the gate is the app variant, not `__DEV__`, so that preview builds have it. The switch affects wzz offers only. Stats are read every 5 s during an active call, logged and kept for the debug screen after the call; no addresses. The selected pair comes from `transport.selectedCandidatePairId`, or else from the nominated pair that succeeded. The existing `__DEV__` media log stays. Keys under `SETTINGS.CALL_DEBUG`: `TITLE` "Diagnóstico de ligação", `FORCE_RELAY` "Forçar retransmissão (relay)", `RTT` "Tempo de ida e volta", `LOSS` "Perda", `JITTER` "Variação (jitter)", `ROUTE` "Rota", `NO_DATA` "Nenhuma ligação medida ainda.".

- [ ] **Step 1: Failing specs.** Assert:
  - `toCallStats`: a relay report gives RTT and jitter in ms (WebRTC reports seconds), loss as lost / (lost + received), both candidate types; pair found with and without `transport`; empty report → `{}`; output holds no address.
  - Dev variant: switch on → `wzzOfferOptions()` is `{ requireRelay: true, iceTransportPolicy: 'relay' }`; off → `{ requireRelay: true }`.
  - **Production variant: `isRelayForced()` is false even after `setRelayForced(true)`, no stats are read, and `CallDebug` renders nothing.**
  - `CallDebug` shows the last values, `NO_DATA` without them, and toggles the switch.
  - A Meta outbound call with the switch on still calls `createOffer` without arguments.
- [ ] **Step 2:** Run `pnpm test src/services/voice src/screens/settings`; the new cases fail.
- [ ] **Step 3:** Implement; enlarge the debug sheet's detent only in the dev variant.
- [ ] **Step 4:** Gates; commit `feat(arqos-calls): add call diagnostics to the dev variant`.

### Task 8: Lab test guide and status

**Files:** `docs/arqos/desenvolvimento.md`, `docs/arqos/fase5-ligacoes-apos-upstream.md`. In pt-BR, in the style of the existing call sections (numbered steps, expected result, results table). No addresses, credentials, phone numbers or names.

- [ ] **Step 1:** New section "Ligações pelo ZuckZap: teste no laboratório" in `desenvolvimento.md`, after the outbound Meta section:
  - Preparation: a new dev build (with Felipe's OK); the server's disposable lab, without push credentials; it needs `https` with a valid certificate, because the app always uses `https` and `wss`; TURN must be reachable by the phone on its own, since an HTTP tunnel does not carry it. Set the address under "Alterar URL" on the login screen, which exists only in the dev variant (use the exact pt-BR label of `LOGIN.CHANGE_URL`).
  - Tests on iPhone and Android: receive and answer; pass; let the turn run out; contact hangs up while ringing and during the call; broker hangs up; call from a conversation and from the Fila; contact declines; contact does not answer (60 s); mute and speaker; Wi-Fi, and 4G with forced relay (route must read `relay`); an inbox without converter (no button, no ring); one Meta call in each direction as a regression check, following the existing guides and their safety rules.
  - What is normal: a short silence right after answering; no ring with the app closed; a network change may drop the call.
  - Messages and causes, including the ZuckZap texts; a results table with RTT, loss, jitter and route.
- [ ] **Step 2:** `fase5-ligacoes-apos-upstream.md`: status table, "Etapas que faltam" and the wzz part of "Onde a Arqos é diferente". State "pronta no app; faltam o laboratório, o build e o teste", and that the native PCM audio is plan B. List what stays out: closed app, network change, line attached to a Meta inbox. Update the status paragraph of `desenvolvimento.md` that says wzz was not started.
- [ ] **Step 3:** Check that links and anchors resolve and that every quoted label and message matches `pt_BR.json`; gates; commit `docs(arqos): add the ZuckZap call test guide`.

---

## After the last task

Review the whole branch against the Review Focus and the spec. Then stop: build, lab test, push and pull request each need Felipe's OK.

## Contract amendments (26/12, after the plan was written)

These override the tasks above where they differ.

- Retryable `rtc_offer` statuses: no response, 502, 503, 504 and 520–524; 500 is final.
- `rtc_offer` does not hold the turn: stop retrying at the end of `ring_seconds`; with less than 4 s of the turn left, send `accept` first and `rtc_offer` after it.
- `accept` 422 → `terminate`.
- Lost `accept` response: the call is ours only when `call_status` is `in-progress`, `call_agent_id` is this user and `additional_attributes.call_device_id` is this device; otherwise close locally without `terminate` and without `pass`.
- Ignore `whatsapp_call.accepted` for a call that has already ended.
- The `rtc_offer` retries never outlive the caller's deadline (ring time before `accept`; the 20 s watchdog after it).
- Outbound pickup fallback for wzz: poll `GET inboxes/:inbox_id/whatsapp_calls/status?call_id=` (`{ state }`; `active` = answered, `ended` = over) instead of the conversation, at the same cadence.
- `rtc_offer` 409 (ended, or answered on another device or on the web panel): close locally without `terminate` and without `pass`. `device_id` is mandatory in `rtc_offer`.
- After a lost `accept` response, a call still ringing for this agent gets `pass`. `accept` is sent at the earliest of: connected; 3 s after the answer was applied; 1 s before the end of the turn.
- The `call_device_id` rule applies only when the call's own provider is `wzz`.
- Switching to `accept` first with an offer already sent: `accept`, then the same `rtc_offer` again (same `offer_id`, same SDP). A new `offer_id` only with a new connection.
- `accept` 500: look the conversation up; `in-progress` for this user with no `call_device_id` key gets `terminate`.
- "No converter" (404 or `enabled: false`) is remembered for 2 hours per inbox.
- The status poll starts after the answer is applied; `ended` still sends `terminate`.
