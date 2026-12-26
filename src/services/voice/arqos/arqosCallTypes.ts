// Call contract of the Arqos server (cw-arqos `arqos_whatsapp_calls_controller.rb`, `call_ringer.rb`).
// Realtime events and HTTP responses both arrive with the server's snake_case keys.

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
  provider?: string;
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

/**
 * Call data in the conversation's `additional_attributes` (`call_ringer.rb`,
 * `call_status_service.rb`). The agent is the one it rings for, then the one who answered.
 */
export type ArqosCallState = {
  call_sid?: string | null;
  // ringing, in-progress, or a final status.
  call_status?: string | null;
  call_agent_id?: number | null;
};

/** Item of `GET whatsapp_calls/pending`; `ring_seconds` is the time left. */
export type ArqosPendingCall = ArqosIncomingEvent & { direction?: string };
