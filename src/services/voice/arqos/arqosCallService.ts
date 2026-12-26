import { apiService, type AccountScopedRequestConfig } from '@/services/APIService';

import type { ArqosPendingCall } from './arqosCallTypes';

// Call requests handle their own errors (see classifyArqosCallError).
// An expired session is still handled by the API interceptor, which logs out.
const OPT_OUT: AccountScopedRequestConfig = { skipGlobalErrorHandler: true };

const postCallAction = async (
  action: 'pre_accept' | 'accept' | 'pass' | 'terminate',
  inboxId: number,
  body: { call_id: string; sdp?: string },
  accountId?: number,
): Promise<void> => {
  await apiService.post(`inboxes/${inboxId}/whatsapp_calls/${action}`, body, {
    ...OPT_OUT,
    ...(accountId ? { accountId } : {}),
  });
};

/**
 * Call routes of the Arqos server. `accountId` is the account of the call, for when the user
 * may have switched to another one; without it the request goes to the selected account.
 */
export class ArqosCallService {
  /** Calls ringing for this user now. */
  static async pending(): Promise<ArqosPendingCall[]> {
    const response = await apiService.get<{ calls: ArqosPendingCall[] }>('whatsapp_calls/pending', {
      ...OPT_OUT,
      // Asked again soon; without a limit, a lost connection would hold back the next request.
      timeout: 8_000,
    });
    return response.data.calls;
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
