import { apiService, type AccountScopedRequestConfig } from '@/services/APIService';
import { getSubscriptionDeviceId } from '@/utils/subscriptionDeviceId';

import type {
  ArqosCallState,
  ArqosConnectResponse,
  ArqosConnectResult,
  ArqosPendingCall,
} from './arqosCallTypes';
import { ARQOS_PICKUP } from './arqosPickupContract';

// Call requests handle their own errors (see classifyArqosCallError).
// An expired session is still handled by the API interceptor, which logs out.
const OPT_OUT: AccountScopedRequestConfig = { skipGlobalErrorHandler: true };

// Without a limit, a lost connection would hold the call screen for as long as the system allows.
const TIMEOUT_MS = 8_000;
// The server calls Meta before it answers this one.
const PRE_ACCEPT_TIMEOUT_MS = 10_000;
// Here it may also send the contact a permission request.
const CONNECT_TIMEOUT_MS = 20_000;

const postCallAction = async (
  action: 'pre_accept' | 'accept' | 'pass' | 'terminate',
  inboxId: number,
  body: { call_id: string; sdp?: string },
  accountId?: number,
): Promise<void> => {
  // Tells the server not to send this device the push that stops the others from ringing.
  const deviceId = await getSubscriptionDeviceId().catch(() => undefined);
  const data = deviceId ? { ...body, device_id: deviceId } : body;
  await apiService.post(`inboxes/${inboxId}/whatsapp_calls/${action}`, data, {
    ...OPT_OUT,
    timeout: action === 'pre_accept' ? PRE_ACCEPT_TIMEOUT_MS : TIMEOUT_MS,
    ...(accountId ? { accountId } : {}),
  });
};

/**
 * Call routes of the Arqos server. `accountId` is the account of the call, for when the user
 * may have switched to another one; without it the request goes to the selected account.
 */
export class ArqosCallService {
  /** Calls ringing for this user now. */
  static async pending(accountId?: number): Promise<ArqosPendingCall[]> {
    const response = await apiService.get<{ calls: ArqosPendingCall[] }>('whatsapp_calls/pending', {
      ...OPT_OUT,
      // Asked again soon; without a limit, a lost connection would hold back the next request.
      timeout: 8_000,
      ...(accountId ? { accountId } : {}),
    });
    return response.data.calls;
  }

  /** The latest call of a conversation, by its display id. */
  static async callState(displayId: number, accountId?: number): Promise<ArqosCallState> {
    const { data } = await apiService.get<{
      inbox_id?: number;
      additional_attributes?: ArqosCallState | null;
    }>(`conversations/${displayId}`, {
      ...OPT_OUT,
      timeout: TIMEOUT_MS,
      ...(accountId ? { accountId } : {}),
    });
    return { ...data.additional_attributes, inbox_id: data.inbox_id };
  }

  /** Calls the contact of a conversation (its display id) with this device's SDP offer. */
  static async connect(
    conversationDisplayId: number,
    sdp: string,
    accountId: number,
  ): Promise<ArqosConnectResult> {
    const { data, status } = await apiService.post<ArqosConnectResponse>(
      `conversations/${conversationDisplayId}/whatsapp_calls/connect`,
      { sdp },
      { ...OPT_OUT, timeout: CONNECT_TIMEOUT_MS, accountId } as AccountScopedRequestConfig,
    );
    if (status === 202 || data.permission_required) {
      return { kind: 'permission_required', inboxId: data.inbox_id };
    }
    if (!data.call_id) throw new Error('The server returned no call id');
    const call = { callId: data.call_id, inboxId: data.inbox_id };
    if (data.provider !== 'meta') return { kind: 'other_provider', ...call };
    const hasPickupEvent = data[ARQOS_PICKUP.responseFlag] === true;
    return { kind: 'ringing', ...call, ...(hasPickupEvent ? { hasPickupEvent } : {}) };
  }

  /** Takes the call and sends the SDP answer; 409 when it no longer rings. */
  static async preAccept(
    inboxId: number,
    callId: string,
    sdp: string,
    accountId?: number,
  ): Promise<void> {
    await postCallAction('pre_accept', inboxId, { call_id: callId, sdp }, accountId);
  }

  /** Confirms the call once the audio is connected. */
  static async accept(inboxId: number, callId: string, accountId?: number): Promise<void> {
    await postCallAction('accept', inboxId, { call_id: callId }, accountId);
  }

  /** Gives the turn to the next broker. */
  static async pass(inboxId: number, callId: string, accountId?: number): Promise<void> {
    await postCallAction('pass', inboxId, { call_id: callId }, accountId);
  }

  static async terminate(inboxId: number, callId: string, accountId?: number): Promise<void> {
    await postCallAction('terminate', inboxId, { call_id: callId }, accountId);
  }
}
