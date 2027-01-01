import type { IceServer } from '@/store/call/callTypes';

import type { ARQOS_PICKUP } from './arqosPickupContract';

// Call contract of the Arqos server (cw-arqos `arqos_whatsapp_calls_controller.rb`, `call_ringer.rb`).
// Realtime events and HTTP responses both arrive with the server's snake_case keys.

/** The call line of an inbox. Where the server names none, it is the primary. */
export type CallLine = 'primary' | 'secondary';
export type LineProvider = 'meta' | 'wzz';
/** The line the server offers when the one asked for cannot call. */
export type AlternateOffer = { line: CallLine; provider: LineProvider };

/** `whatsapp_call.incoming`: it is this user's turn to answer. */
export type ArqosIncomingEvent = {
  call_id: string;
  sdp?: string | null;
  from?: string | null;
  // Display id of the conversation, not its database id.
  conversation_id: number;
  inbox_id: number;
  account_id: number;
  contact_name?: string | null;
  // That of the call's line.
  provider?: string;
  line?: CallLine;
  ring_seconds?: number;
};

/** `whatsapp_call.withdrawn`: the turn passed on, or someone else answered. */
export type ArqosWithdrawnEvent = {
  call_id: string;
  conversation_id: number;
  account_id: number;
};

/** `whatsapp_call.terminated`: the call ended. */
export type ArqosTerminatedEvent = {
  call_id: string;
  status?: string;
  duration?: number | null;
  conversation_id: number;
  account_id: number;
};

/** `whatsapp_call.answer`: Meta's SDP answer to a call this user made, sent to all their devices. */
export type ArqosAnswerEvent = {
  call_id: string;
  sdp?: string | null;
  conversation_id: number;
  account_id: number;
};

/** `ARQOS_PICKUP` events of a call this user made, sent to all their devices. */
export type ArqosPickupEvent = {
  call_id: string;
  conversation_id: number;
  account_id: number;
};

/** `whatsapp_call.permission_update`: the contact answered the request to be called. */
export type ArqosPermissionUpdateEvent = {
  conversation_id: number;
  inbox_id: number;
  account_id: number;
  // APPROVED or DENIED.
  status?: string;
  line?: CallLine;
  provider?: string;
};

/** Why the request for the contact's permission was not sent. */
export const ARQOS_PERMISSION_ERRORS = [
  'permission_rate_limited',
  'permission_request_failed',
] as const;
export type ArqosPermissionError = (typeof ARQOS_PERMISSION_ERRORS)[number];

/** Response of `whatsapp_calls/connect`; with 202 the contact has to allow the call first. */
export type ArqosConnectResponse = {
  call_id?: string;
  permission_required?: boolean;
  permission_requested?: boolean;
  // May be one this app does not know.
  permission_error?: unknown;
  conversation_id: number;
  inbox_id: number;
  line?: string;
  provider?: string;
  // Not checked: see `alternateOf`.
  alternate?: unknown;
  [ARQOS_PICKUP.responseFlag]?: boolean;
};

export type ArqosConnectResult =
  | {
      kind: 'ringing';
      callId: string;
      inboxId: number;
      line: CallLine;
      provider: LineProvider;
      // The server will tell when the contact picks up.
      hasPickupEvent?: boolean;
    }
  // Placed by another line or provider, without the audio of this device: the contact would hear
  // nothing.
  | { kind: 'other_provider'; callId: string; inboxId: number }
  | {
      kind: 'permission_required';
      inboxId: number;
      line: CallLine;
      // The contact got the request. False with an `alternate`, which the user may prefer, or when
      // sending it failed.
      requested: boolean;
      alternate: AlternateOffer | null;
      permissionError?: ArqosPermissionError;
    };

/** Answer to a request to call the contact; `approved`: they had already allowed it. */
export type ArqosPermissionStatus = 'requested' | 'approved';

/** Response of `whatsapp_calls/rtc_config`; `expires_at` in epoch seconds. */
export type ArqosRtcConfigResponse = {
  enabled: boolean;
  ice_servers?: IceServer[];
  expires_at?: number;
};

/** The server's WebRTC converter for ZuckZap (`wzz`) calls of an inbox. */
export type ArqosRtcConfig = { enabled: false } | { enabled: true; iceServers: IceServer[] };

/** Response of `whatsapp_calls/rtc_offer`. */
export type ArqosRtcOfferResponse = { call_id?: string; sdp?: string; offer_id?: string };

/** Whether the converter still holds this device's connection when the call is accepted. */
export type ArqosRtcState = 'active' | 'none';

/** States of `whatsapp_calls/status`; `active`: the contact answered. */
export const ARQOS_RTC_CALL_STATES = [
  'calling',
  'ringing',
  'connecting',
  'active',
  'ended',
] as const;
export type ArqosRtcCallState = (typeof ARQOS_RTC_CALL_STATES)[number];

/**
 * Call data in the conversation's `additional_attributes` (`call_ringer.rb`,
 * `call_status_service.rb`). The agent is the one it rings for, then the one who answered.
 */
export type ArqosCallState = {
  call_sid?: string | null;
  // inbound or outbound.
  call_direction?: string | null;
  // ringing, in-progress, or a final status.
  call_status?: string | null;
  call_agent_id?: number | null;
  // ZuckZap calls only, and may be left over from one: the `device_id` that accepted. Null when the
  // web panel answered; absent when the server did not record it.
  call_device_id?: string | null;
  // 'meta' or 'wzz', that of the line of the call; absent on older servers.
  call_provider?: string | null;
  // Of the conversation, not one of its attributes.
  inbox_id?: number;
};

/** Item of `GET whatsapp_calls/pending`; `ring_seconds` is the time left. */
export type ArqosPendingCall = ArqosIncomingEvent & { direction?: string };
