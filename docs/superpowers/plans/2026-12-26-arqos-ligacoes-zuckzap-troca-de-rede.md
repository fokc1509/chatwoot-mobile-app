# Arqos ZuckZap (wzz) calls across a network change — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A wzz call that is active, or placed and still ringing, survives a network change or a short loss: the app makes a new audio connection on the same call and the conversation goes on.

**Architecture:** The engine learns to replace the peer connection inside the current session, so the microphone track, the session number, mute and hold survive and every existing handler keeps working. A controller for wzz only watches the connection and the network, runs one attempt at a time within 20 s, and ends the call when that fails. The inbound and outbound sequences arm it once the call is claimed; the screens read one small slice.

**Tech Stack:** React Native 0.86 / Expo 57, react-native-webrtc 124, `@react-native-community/netinfo` 12, TypeScript, Redux Toolkit, Jest.

**Spec:** `docs/superpowers/specs/2026-12-26-arqos-ligacoes-zuckzap-troca-de-rede-design.md` (binding). Server contract: "Server contract" and "Contract amendments" in `docs/superpowers/plans/2026-12-26-arqos-ligacoes-zuckzap.md`.

## Global Constraints

- Meta call behaviour must not change (existing Meta specs keep passing unmodified; the 4 s lost-connection hang-up stays for Meta).
- wzz only, and only for a claimed call (inbound after `accept`, outbound after `connect`).
- Never two live audio connections, never an open microphone after the call ended.
- Never Google STUN for wzz — only `rtc_config` servers with `requireRelay: true`.
- A new connection always uses a NEW `offer_id`; a repeat after 502/503/504/520–524/no response uses the SAME `offer_id` (at most 2 repeats) inside the deadline.
- `rtc_offer` 409 → close locally without `terminate`; other final errors after the claim → `terminate`.
- No reconnect past 20 s from the loss.
- No native code changes (nothing under `modules/`, `patches/`, `app.config.ts`, `package.json`).
- Logs carry the step and the call id only (never SDP, raw axios errors, TURN credentials, phone numbers, IPs).
- No push/EAS/dev server/cache clearing.
- Never amend or rebase. Commits end with the implementer's own Co-Authored-By line.
- Gates before every commit: `pnpm test`, `pnpm exec tsc --noEmit`, `pnpm lint`.
- Commit only own files with explicit `git add <paths>`.
- User strings through i18n: `src/i18n/pt_BR.json` and the same keys in `src/i18n/en.json`. Small hunks in upstream-owned files (`webrtcEngine.ts`, `callEngine.ts`, `callSessionCore.ts`, `src/screens/call/**`).

A spec that mixes Meta and wzz (such as `arqosSystemCall.spec.ts`) may gain entries in its engine mock; none of its Meta assertions may change.

## Review Focus

1. **The call hangs open, or ends too early.** For a watched call the 4 s hang-up is gone, so the controller's 20 s limit is the only thing that ends a dead call. It must fire offline, during an open request and between attempts, and exactly once. Meta must still end at 4 s. (Tasks 1, 2, 3)
2. **Microphone or connection left open.** End, `terminated` or logout at any await of an attempt leaves zero open connections, stopped tracks, and no further request except the normal `terminate`. (Tasks 1, 2, 3)
3. **A stale answer reaches the new connection.** An offer that was in flight when the connection was replaced (the first offer of the call included) must not be applied, retried, or end the call. (Tasks 2, 3, 4)
4. **A pickup during the reconnect is lost.** `accepted` or `status: active` in that window makes the call active, and the poll runs even when the first offer never got its answer. (Task 4)
5. **Audio choices change.** Muted stays muted at every instant, not only at the end; speaker and hold come back; a route the user picks meanwhile wins. (Tasks 1, 2)

## Rulings on the spec

- **Same microphone track.** The attempt closes only the peer connection. Reopening the microphone could fail in the background and would lose the mute for a moment.
- **"One attempt at a time" across a second network change.** If the network changes to another online network during an attempt, that attempt is abandoned (connection closed, answer ignored, no more repeats) and a new one starts at once. Waiting for a request on a dead network can use up 8 s of the 20.
- **The limit counts from the loss:** the `disconnected` event (not 2 s later) or the network event. A successful reconnect ends that loss; a later loss gets its own 20 s.
- **Recovery on its own.** If the old connection returns to `connected` before it was closed, and no network change was seen, nothing is replaced.
- **An attempt gets 8 s to connect** after its answer is applied; then it counts as a retryable failure. ICE alone could take longer than the whole limit to report `failed`.
- **Local failures** (no relay candidate, answer not applied) are retryable, like an unsettled request. `rtc_config` saying that there is no converter is final.
- **The counter goes on:** an active call shows "Reconectando… 00:42"; a ringing one shows only "Reconectando…". It takes precedence over "Em espera".
- **409 notice:** "A ligação foi encerrada." (`ENDED`), as in the outbound 409 today.
- **The 60 s ring limit still applies** during a reconnect and ends with "O cliente não atendeu.".
- **Inbound claimed with the connection already failed** now reconnects instead of sending `terminate`: the spec asks for it after `accept`. One case of `arqosWzzInbound.spec.ts` changes. A failure before `accept` still sends `pass`.

## Risks only a device can settle

| Risk | Safest JS-only approach in this plan | What to look for |
| --- | --- | --- |
| iOS: closing the only connection stops WebRTC's audio unit, and CallKit does not activate the session again (`didActivate` comes once per call). The new connection could be mute in both directions. | The track, `isAudioEnabled` and the system call are never touched; the gap between the two connections is only as long as it takes to create one. | Sound in both directions after each reconnect on iPhone. If silent: stop and report. Calling the existing `activateWebrtcAudio()` is a candidate, but it competes with CallKit for the session, so do not add it without a device test. |
| iOS may suspend JavaScript while no audio flows, so timers run late. | Every limit compares `Date.now()` with the deadline when it runs; a late wake-up past 20 s ends the call instead of trying again. | Network change with the screen locked. |
| Android: disposing the old connection natively while its microphone track is in use by the new one. The JavaScript library disposes a connection by itself once closed. | The track is added again to the new connection, which gets its own sender. | Sound from the phone to the contact after the second reconnect of the same call; no crash. |
| The phone may leave the speaker when its audio restarts, and the store sees that as a choice of the user. | `followSpeaker`, plus a count of the requests made through the app. A route picked in the system's own screen during the reconnect may still be undone. | Speaker on before and after. |
| NetInfo may report late, or not at all (Wi-Fi to another Wi-Fi, VPN). | The connection state is a second, independent trigger. | Time from the change until "Reconectando…". |
| An old offer may reach the converter after the new one and take its place. | The old one is not repeated. If it still happens, the new connection fails and a new reconnect starts. | A second reconnect right after the first. |
| With no network at 20 s, `terminate` cannot leave the phone. | The app closes the call anyway. Outbound keeps trying as today; the converter cuts at 30 s. | Airplane mode for 30 s: the contact's side ends by itself. |

## File map

| File | Responsibility |
| --- | --- |
| `src/services/voice/webrtcEngine.ts` (modify) | Replace the connection in the session; report its state to a watcher |
| `src/services/voice/callEngine.ts` (modify) | Same, at the level the store uses; connection number; speaker requests |
| `src/services/voice/networkChanges.ts` (new) | NetInfo reduced to type and online/offline |
| `__mocks__/@react-native-community/netinfo.js` (new) | The package's own Jest mock, for every spec |
| `src/store/call/arqosReconnectSlice.ts` (new) | Which call is reconnecting |
| `src/store/call/arqosSpeaker.ts` (new) | `followSpeaker`, moved from `arqosWzzInbound.ts` |
| `src/store/call/arqosWzzReconnect.ts` (new) | Triggers, attempts, limit, outcome |
| `src/store/call/arqosWzzInbound.ts`, `arqosOutboundActions.ts`, `arqosCallActions.ts`, `src/services/voice/callSessionCore.ts` (modify) | Arm and stop the controller |
| `src/screens/call/hooks/useCallStatusText.ts`, `utils/callStatusText.ts` (modify) | "Reconectando…" |
| `src/services/voice/callDebug.ts`, `callStats.ts`, `src/screens/settings/components/CallDebug.tsx` (modify) | Count and duration |

Tasks run in order. Do not build the branch between Tasks 1 and 4.

---

### Task 1: Replace the connection of the current session

**Files:** modify `src/services/voice/webrtcEngine.ts`, `src/services/voice/callEngine.ts`; create `src/services/voice/specs/webrtcReplaceConnection.spec.ts`; extend `src/services/voice/specs/callEngine.spec.ts` with new cases only.

**Consumes:** the existing `Session`, `openSession`, `teardown`, `applyTrackState`, `waitForIceGatheringComplete`, `OfferOptions`, `RelayUnavailableError`.

**Produces:**

```ts
// webrtcEngine.ts
export type ConnectionState =
  | 'new' | 'connecting' | 'connected' | 'disconnected' | 'failed' | 'closed';
/** `released`: the session is over; nothing follows it. */
export type ConnectionWatcher = (state: ConnectionState | 'released') => void;

webrtcEngine.watchConnection(watcher: ConnectionWatcher): void;
webrtcEngine.replaceConnection(iceServers: IceServer[], options: OfferOptions): Promise<string>;

// callEngine.ts
callEngine.whatsapp.replaceConnection: (iceServers: IceServer[], options: OfferOptions) => Promise<string>;
callEngine.whatsapp.watchConnection: (watcher: ConnectionWatcher) => void;
/** Changes with every new session and every replaced connection. */
callEngine.connection: () => number;
/** How many times a route was asked for through the app. */
callEngine.routeRequests: () => number;
```

Rules:

- `watchConnection` applies to the current session and lasts through its replacements. It reports the current state at once, cancels a running 4 s timer, and from then on that session never reaches the lost-connection handler. Without a session it reports `released` at once.
- `teardown` reports `released` once, after the tracks are stopped and the connection is closed. A session nobody watches behaves exactly as today.
- `replaceConnection`, in this order: reject without a session or (with `RelayUnavailableError`) without servers; close the current connection; create the new one with the same local stream and an empty remote list; gather; return the SDP. It does not touch the speaker, `InCallManager`, the Android audio token, ringback or `callEngine.session()`.
- A failure closes only the new connection: the session, its microphone track and its watcher stay for the next attempt. A newer `replaceConnection`, a hang-up or a new session makes an open one reject and close what it created.
- `setWebrtcConnectedHandler`'s handler fires once per connection, so also for a replacement. Events of a closed connection, `ontrack` included, are ignored.
- Share the wiring of a connection between `openSession` and `replaceConnection`; do not duplicate it.

- [ ] **Step 1: Failing specs.** Reuse the `FakeConnection` approach of `webrtcOfferOptions.spec.ts` (fake timers, every created connection recorded). Assert:
  - The old connection's `close` runs before the new one is constructed; `getUserMedia` was called once in all; the same track was added to both; its `stop` was not called.
  - `callEngine.session()` is unchanged and `callEngine.connection()` differs; the servers and `iceTransportPolicy` reach the constructor; there is no `stun:` URL; an offer without a relay rejects with `RelayUnavailableError`, and a second `replaceConnection` then works.
  - **Muted and on hold before: `track.enabled` is false at every point of the replacement**, and a remote stream arriving on the new connection is disabled while on hold. `setMuted(true)` during the replacement also holds.
  - **Watched: `disconnected`, `failed` or `closed` for 60 s never calls the lost handler, also when the 4 s timer was already running at `watchConnection`. Not watched: it is called at 4 s, as today.**
  - The watcher gets the current state at once, then each state of the new connection, and nothing from the old one; `released` comes exactly once on `hangup`.
  - The connected handler fires again for the replacement, and not twice for the same one.
  - **`hangup` while the replacement gathers: the promise rejects, the track is stopped, every connection is closed.** Same for a second `replaceConnection`, with the track still live.
  - `callEngine.routeRequests()` grows with `setSpeaker` and `setAudioRoute`.
- [ ] **Step 2:** Run `pnpm test src/services/voice`; the new cases fail because the methods do not exist.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Gates; the existing `webrtc*.spec.ts` files pass with no diff; commit `feat(arqos-calls): replace the connection of a call in progress`.

### Task 2: The reconnect controller

**Files:** create `src/services/voice/networkChanges.ts`, `__mocks__/@react-native-community/netinfo.js`, `src/store/call/arqosReconnectSlice.ts`, `src/store/call/arqosSpeaker.ts`, `src/store/call/arqosWzzReconnect.ts`, `src/services/voice/specs/networkChanges.spec.ts`, `src/store/call/specs/arqosWzzReconnect.spec.ts`; modify `src/store/call/arqosWzzInbound.ts` (only the move of `followSpeaker`), `src/store/reducers.ts`, `src/store/index.ts` (persist blacklist), `src/i18n/pt_BR.json`, `src/i18n/en.json`.

**Consumes:** Task 1; `ArqosCallService.rtcConfig`, `rtcOffer(inboxId, callId, sdp, accountId, deadline, canRetry, offerId)`; `isUnsettledRtcRequest`; `fixAnswerSetup`; `wzzOfferOptions`; `keepAudioChoices`; `selectUserId`.

**Produces:**

```ts
// networkChanges.ts — type and online/offline only; never the details, which hold addresses
export type NetworkState = { type: string; isOnline: boolean };
/** The first call has no `before`; later ones come only when either field changed. */
export const watchNetwork: (
  listener: (now: NetworkState, before: NetworkState | null) => void,
) => () => void;

// arqosReconnectSlice.ts, registered as `arqosReconnect`; cleared on `auth/logout`
export const reconnectStarted: ActionCreatorWithPayload<string>; // callSid
export const reconnectEnded: ActionCreatorWithoutPayload;
/** False when the slice is missing, as in the partial stores of other specs. */
export const selectIsReconnecting: (state: RootState, callSid?: string) => boolean;

// arqosSpeaker.ts
export const followSpeaker: (getState: () => RootState) => () => boolean;

// arqosWzzReconnect.ts — callbacks, so that it does not import arqosCallActions
export type WzzWatchOptions = {
  call: { callSid: string; inboxId: number; accountId: number | undefined };
  dispatch: AppDispatch;
  getState: () => RootState;
  /** Drops the limit on the time the audio has to connect: the 20 s here replace it. */
  stopAudioLimit: () => void;
  /** The converter answered an offer of a reconnect. */
  onAnswered?: () => void;
  /** Closes the call here, without a request. */
  closeEnded: () => void;
  /** Ends the call, which sends `terminate`. */
  endCall: () => void;
};
/** Keeps the current engine session of a claimed call connected, until it is released. */
export const watchWzzCall: (options: WzzWatchOptions) => void;
export const stopWatchingWzzCall: () => void;
```

`NetInfo`'s `isConnected: null` counts as online and the type `unknown` is not a change. New key `CONVERSATION.CALLS.ARQOS.CONNECTION_LOST`: "A ligação caiu por falta de conexão." / "The call dropped because the connection was lost."

Behaviour. A **loss** starts at `disconnected`, `failed`/`closed`, or a network event (offline, or online with another type, or back online), and sets `deadline = loss + 20 s`. **Reconnecting** (slice set, `stopAudioLimit()` called) starts at `failed`/`closed`, at a network event, or when `disconnected` has lasted 2 s; `connected` within those 2 s cancels the loss.

| Moment | What happens |
| --- | --- |
| Offline | No attempt; the deadline runs. Back online → attempt at once |
| Attempt | `rtcConfig` (its cache renews expired credentials) → `replaceConnection` → `rtcOffer` with a new `randomUUID()` and the deadline → `applyAnswer(fixAnswerSetup(sdp))` → `onAnswered` → up to 8 s for `connected` |
| Retryable failure | `isUnsettledRtcRequest`, a local error, `failed`, or the 8 s: again after 1 s, or at once when the network comes back |
| Another online network during an attempt | The attempt is abandoned and a new one starts |
| `connected` | Slice cleared; speaker restored if `followSpeaker` says so; `keepAudioChoices` |
| `rtc_offer` 409 | `closeEnded()` |
| Any other final error, or the deadline | Toast `CONNECTION_LOST`, then `endCall()`, once |
| `released`, call gone from the store, other user, `stopWatchingWzzCall` | Everything stops: timers, network subscription, slice, results of open requests |

After every await and in every timer, check that the attempt is the latest, the call is in the store, the user is the same and `callEngine.session()` has not changed. `rtcOffer`'s `canRetry` is that same check. `followSpeaker` treats a change in `callEngine.routeRequests()` as the user's choice, so a speaker turned off during a reconnect stays off. Log each step (`reconnect: lost`, `offer`, `answered`, `done`, `failed (<status>)`) through `callLogger.debug`.

- [ ] **Step 1: Failing specs** with the real `calls` and `arqosReconnect` reducers, the real `callEngine`, a mocked `webrtcEngine` whose watcher the test drives, a mocked `ArqosCallService`, `watchNetwork` driven by the test and fake timers. Assert:
  - Triggers: `disconnected` for 1,999 ms then `connected` → no request; for 2,000 ms → one attempt; `failed` → at once; wifi → cellular with the connection still `connected` → at once; the first network report → nothing.
  - One attempt sends `rtcConfig`, `replaceConnection(servers, { requireRelay: true })`, `rtcOffer(…, loss + 20_000, expect.any(Function), <new id>)`, `applyAnswer` with `a=setup:active`, in this order.
  - **One at a time:** repeated `failed` and equal network reports during an attempt start nothing. A 502 that survives the repeats → the next attempt 1 s later with another `offer_id`. A second network change → the first answer, arriving later, is not applied, and its `canRetry()` is false.
  - Offline for 5 s → no attempt until the network is back, then one at once. An old connection that recovers by itself during the 2 s is kept.
  - **Limit, by table — offline all along; `rtcConfig` pending; `replaceConnection` pending; `rtcOffer` pending; answered but never `connected`; waiting between attempts: nothing at 19,999 ms, and at 20,000 ms one toast and one `endCall`.** For a `disconnected` loss the time counts from the event. A clock that jumped past the limit starts no attempt.
  - 409 → `closeEnded` once and no `endCall`; 404, 422, 500 and "no converter" → toast and one `endCall`.
  - **By table — `released`, call removed, logout or `stopWatchingWzzCall`, at each await and while waiting: no later request, toast, `endCall` or `applyAnswer`; slice cleared; network unsubscribed; no timer left (`jest.getTimerCount()` is 0).**
  - Success with mute, hold and speaker on → `setMuted(true)`, `setHold(true)`, `setSpeaker(true)`. Speaker lost to the earpiece by the phone → restored; turned off by the user during the reconnect → stays off.
  - A second loss after a success gets a new 20 s.
  - Logged text matches no `/v=0|turn|candidate|\d+\.\d+\.\d+\.\d+/`.
  - `networkChanges.spec.ts`: baseline, changes, `null`, `unknown`, unsubscribe; the listener never receives `details`.
- [ ] **Step 2:** Run `pnpm test src/store/call/specs/arqosWzzReconnect.spec.ts src/services/voice/specs/networkChanges.spec.ts`; they fail on the missing modules.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Gates; `arqosWzzInbound.spec.ts` passes with no diff; commit `feat(arqos-calls): add the reconnect controller for ZuckZap calls`.

### Task 3: Inbound calls

**Files:** modify `src/store/call/arqosWzzInbound.ts`, `src/services/voice/callSessionCore.ts` (logout block); extend `src/store/call/specs/arqosWzzInbound.spec.ts`; create `src/store/call/specs/arqosWzzReconnectFlow.spec.ts`. Add `watchConnection` and `replaceConnection` to the engine mock of each spec that answers a wzz call.

**Consumes:** `watchWzzCall`, `stopWatchingWzzCall` (Task 2); `callEngine.connection` (Task 1); the module's own `activate`, `connectActive`, `finishConnection`, `failActive`, `endWithNotice`.

**Produces:** no new export. Rules:

- Arm right after `activate()` when the session already carries a connection or a sent offer. For `rtc: "none"`, arm in `connectActive` once `createOffer` has resolved: before that there is no connection to keep, and today's 20 s limit covers it.
- Remove the `terminate` for a connection that had failed when `accept` returned: activate and arm, and the watcher's first report starts the reconnect.
- `isCurrent` also compares `callEngine.connection()` with the value taken when the flow made or adopted its connection. Once the controller replaces it, `finishConnection`, `connectActive` and their error paths stop silently.
- `closeEnded` is the existing 409 branch of `failActive` with the notice `ENDED`; share the code. `endCall` is `context.endCall`; `stopAudioLimit` is `context.stopConnecting`.
- On logout, `callSessionCore` calls `stopWatchingWzzCall()` before it releases the media.

- [ ] **Step 1: Failing specs.** In `arqosWzzInbound.spec.ts`:
  - Not watched before `accept` returns, nor after a failed or abandoned claim; watched exactly once for `rtc: "active"`, `rtc: "none"`, accept first, and a claim found by lookup.
  - Change the case "ends a claimed call whose connection had already failed": now the call stays active, a new offer goes out, and there is no `terminate`. The variant that fails before `accept` still sends `pass`.
  - **Accept first, network change while the repeated first offer is open: its late answer is not applied and its late 409 or 500 changes nothing; the reconnect's own answer is applied.**
  - The audio limit no longer ends the call once a reconnect started; the reconnect's limit does, with `CONNECTION_LOST`.
- [ ] **Step 2: Failing flow spec** (`arqosWzzReconnectFlow.spec.ts`) with the real engine, the real session core and slices, the fake peer connection of Task 1, and mocks only for the service, NetInfo and the native module:
  - wifi → cellular in an active wzz call: at no moment are two connections open; the call ends up `connected`. **`calls.calls` is the same reference before and after, so `useSystemCallBridge` has nothing to report**; the native module gets no `ended` state and no `callKitEndCall`; `activeSince` is unchanged.
  - Connection lost for good and no network → call alive at 4 s and at 19.9 s; at 20 s one `terminate`, tracks stopped, zero open connections.
  - **End, `terminated` and logout in the middle of the attempt → tracks stopped, zero open connections, no new `rtcOffer` during the next 60 s; one `terminate` for End, none for the others.**
  - **A Meta call in the same harness ends 4 s after the loss, as today, and never subscribes to the network.**
- [ ] **Step 3:** Run both specs; the new cases fail.
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Gates; `arqosCallActions.spec.ts` and `logoutReleasesMedia.spec.ts` pass with no diff; commit `feat(arqos-calls): keep an answered ZuckZap call across a network change`.

### Task 4: Outbound calls, ringing and answered

**Files:** modify `src/store/call/arqosOutboundActions.ts`, `src/store/call/arqosCallActions.ts` (one condition in `end`); extend `src/store/call/specs/arqosWzzOutbound.spec.ts` and `specs/arqosWzzReconnectFlow.spec.ts`.

**Consumes:** `watchWzzCall` (Task 2); `callEngine.connection` (Task 1); the module's own `placed`, `closeEnded`, `isStillPlaced`, `sendWzzOffer`, `keepCheckingPickup`, `endWithNotice`.

**Produces:** no new export. Rules:

- `ring` arms the controller after `addCall`, only when the audio goes through the converter; a call that is cancelled or already over is not armed.
- `sendWzzOffer` takes `callEngine.connection()` when it starts. Once that changes, its answer, its repeats and its errors (409 included) are ignored: the reconnect's own offer gets the same verdict.
- `onAnswered` sets `placed.isAnswered`. Otherwise a call whose first offer was abandoned would never ask for the pickup.
- `stopAudioLimit` drops only the `audio` limit. The `ring` limit and the 4 s `check` go on. A pickup that arrives during the reconnect may set a new `audio` limit; it is never shorter than what is left of the reconnect, and `connected` drops it.
- The connected handler already runs again for a new connection (Task 1); that activates a call picked up meanwhile and restarts the poll. Do not add a second path.
- In `arqosCallActions.end`, the `CONNECT_FAILED` notice for a failed connection is not for `media: 'wzz'`: a user who taps End during a reconnect gets no notice.

- [ ] **Step 1: Failing specs.** Assert:
  - Ringing with the audio connected, then a loss and a reconnect: still ringing, `ring` still ends it 60 s after the start, one poll at a time.
  - **Pickup during the reconnect, by table (`accepted` event; `status: active` from the poll; socket reconnect) × (audio had connected before; never connected): the call becomes active once, `activeSince` is the time of the pickup, or that of the audio when it never connected before, and the call survives the next 120 s.**
  - **Network change right after `connect`, with the first `rtc_offer` open: a second offer with another `offer_id`; the first answer, arriving later, is not applied; its late 409 or 500 does not end the call; the poll starts after the reconnect.**
  - `status: ended` during the reconnect → closed as today, with one `terminate`. 409 from the reconnect's offer → `ENDED` and no `terminate`.
  - The limit with the contact ringing → `CONNECTION_LOST` and exactly one `terminate`. End during the reconnect → one `terminate`, no notice.
  - An answered call reconnects and `activeSince` does not change.
  - The existing case "ends the call when its connection is lost" passes unmodified.
  - Meta outbound: `watchConnection` is never called.
- [ ] **Step 2:** Run `pnpm test src/store/call/specs/arqosWzzOutbound.spec.ts src/store/call/specs/arqosWzzReconnectFlow.spec.ts`; the new cases fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Gates; `arqosOutboundActions.spec.ts` passes with no diff; commit `feat(arqos-calls): keep a placed ZuckZap call across a network change`.

### Task 5: "Reconectando…" on the call screen

**Files:** modify `src/screens/call/utils/callStatusText.ts`, `src/screens/call/hooks/useCallStatusText.ts`, `src/i18n/pt_BR.json`, `src/i18n/en.json`; extend `src/screens/call/utils/specs/callStatusText.spec.ts`; create `src/screens/call/hooks/specs/useCallStatusText.spec.tsx`.

**Consumes:** `selectIsReconnecting` (Task 2).

**Produces:** `CallStatusFlags` gains `isReconnecting?: boolean`. The hook reads the selector for `call.callSid`, so the full screen, the lock screen and the minimised bar all get it without a change of their own. Key `CONVERSATION.CALLS.ARQOS.RECONNECTING`: "Reconectando…" / "Reconnecting…".

- [ ] **Step 1: Failing specs.** Assert:
  - Connected and reconnecting → `Reconectando… 00:05`; ringing → `Reconectando…`; on hold and reconnecting → the reconnecting text; without the flag, every existing case is unchanged.
  - Hook: the text appears and goes away with the slice, the duration keeps counting meanwhile, and a reconnect of another call changes nothing.
  - Both keys, and `CONNECTION_LOST`, exist in both language files.
- [ ] **Step 2:** Run `pnpm test src/screens/call`; the new cases fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Gates; commit `feat(arqos-calls): show when a ZuckZap call is reconnecting`.

### Task 6: Diagnostics, lab guide and status

**Files:** modify `src/services/voice/callDebug.ts`, `callStats.ts`, `callEngine.ts`, `src/store/call/arqosWzzReconnect.ts`, `src/screens/call/hooks/useMediaDebugLog.ts`, `src/screens/settings/components/CallDebug.tsx`, both language files, and the specs `callDebug`, `useMediaDebugLog`, `CallDebug` and `arqosWzzReconnect`; docs `docs/arqos/desenvolvimento.md`, `docs/arqos/fase5-ligacoes-apos-upstream.md`.

**Consumes:** the controller's loss time and success (Task 2).

**Produces:**

```ts
// CallStats gains; absent when there was none
reconnectsMs?: number[]; // from each loss until connected again

// callDebug.ts; inert outside the dev variant
export const noteReconnect: (durationMs: number) => void;
export const resetReconnects: () => void; // callEngine calls it for every new session
// getLastCallStats() includes reconnectsMs, also when nothing else was measured
```

The reset belongs to the new engine session, not to the call becoming active, so that a reconnect while ringing still counts. `useMediaDebugLog` logs what `getLastCallStats()` returns. The debug sheet shows a row only when there was a reconnect: key `SETTINGS.CALL_DEBUG.RECONNECTS`, "Reconexões" / "Reconnections", value such as `2 (1.8 s, 2.4 s)`.

- [ ] **Step 1: Failing specs.** Assert: two reconnects → `[call] stats` contains `"reconnectsMs":[1800,2400]`; a failed reconnect is not counted; a replaced connection keeps the list and a new session or a logout clears it; the production variant records nothing; without reconnects the log and the sheet are as before.
- [ ] **Step 2:** Run `pnpm test src/services/voice src/screens src/store/call`; the new cases fail.
- [ ] **Step 3:** Implement; gates; commit `feat(arqos-calls): count the reconnects in the call diagnostics`.
- [ ] **Step 4: Lab guide**, in pt-BR and in the style of the section "Ligações por ZuckZap (laboratório)" of `desenvolvimento.md` (numbered steps, expected result, rows in the results table). Tests after 4.11, on iPhone and Android:

  | Test | Expected |
  | --- | --- |
  | 4.12 Active call, Wi-Fi → 4G/5G and back, three times, with the seconds of silence noted | "Reconectando…", then sound in both directions; the time does not restart |
  | 4.13 The same with mute, then speaker, then the screen locked | Each choice kept; the call stays on the system screen |
  | 4.14 Airplane mode for 5 s, then for 30 s | 5 s: comes back. 30 s: ends at about 20 s with "A ligação caiu por falta de conexão."; the contact's side ends within about 30 s |
  | 4.15 Placed call still ringing: change the network; the contact picks up during "Reconectando…" | Goes on ringing; becomes active when picked up |
  | 4.16 End, and the contact hanging up, during "Reconectando…" | Closes at once; the microphone indicator goes off |
  | 4.17 Meta: change the network | As before this stage: the call may drop |

  Also update: "O que é normal ver" and "Limites conhecidos", which say that a network change is not handled; the message table (the new notice); how to read "Reconexões"; the branch name in the build step.
- [ ] **Step 5: Status** in `fase5-ligacoes-apos-upstream.md`: remove the network change from "O que fica fora da etapa 4" and from "Etapas que faltam"; add the reconnect to the contract list (new connection and `offer_id`, 20 s, 409 without a request, other final errors `terminate`); state "pronta no app; falta testar no aparelho" and list the open items of "Risks only a device can settle". The text there still says that stage 4 never ran on a device: record only that the call was tested in the lab on an iPhone on 26/12, as the spec does.
- [ ] **Step 6:** Check that links and anchors resolve and that quoted texts match `pt_BR.json`; no address, credential or phone number; gates; commit `docs(arqos): add the network change tests for ZuckZap calls`.

---

## After the last task

Review the whole branch against the Review Focus and the spec. Then stop: build, lab test, push and pull request each need Felipe's OK.
