/**
 * How the Arqos server tells that the contact picked up a call this user made. The only place with
 * these names.
 */
export const ARQOS_PICKUP = {
  // In the response of `connect`: this server will send `acceptedEvent` for the call.
  responseFlag: 'pickup_event',
  acceptedEvent: 'whatsapp_call.accepted',
  // The contact's phone is ringing. May never come.
  ringingEvent: 'whatsapp_call.ringing',
} as const;
