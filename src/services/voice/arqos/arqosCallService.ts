import { randomUUID } from 'expo-crypto';

import { apiService, type AccountScopedRequestConfig } from '@/services/APIService';
import { getHttpStatus } from '@/utils/httpUtils';
import { getSubscriptionDeviceId } from '@/utils/subscriptionDeviceId';

import { alternateOf, isUnsettledRtcRequest } from './arqosCallErrors';
import { ARQOS_RTC_CALL_STATES } from './arqosCallTypes';
import type {
  ArqosCallState,
  ArqosConnectResponse,
  ArqosConnectResult,
  ArqosPendingCall,
  ArqosPermissionStatus,
  ArqosRtcCallState,
  ArqosRtcConfig,
  ArqosRtcConfigResponse,
  ArqosRtcOfferResponse,
  ArqosRtcState,
  CallLine,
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

const RTC_OFFER_ATTEMPTS = 3;
const RTC_OFFER_RETRY_DELAY_MS = 500;
// The TURN credentials must outlive the start of a call.
const RTC_CONFIG_MARGIN_MS = 5 * 60_000;
// Agreed with the server, which most inboxes would otherwise ask at every return to the app.
const RTC_DISABLED_TTL_MS = 2 * 60 * 60_000;

type RtcConfigEntry = { config: Promise<ArqosRtcConfig>; validUntil: number };
// In memory only: the TURN credentials are never stored.
const rtcConfigs = new Map<string, RtcConfigEntry>();

const requestRtcConfig = async (
  inboxId: number,
  accountId: number,
  line: CallLine,
): Promise<{ config: ArqosRtcConfig; validUntil: number }> => {
  const { data } = await apiService
    .get<ArqosRtcConfigResponse>(`inboxes/${inboxId}/whatsapp_calls/rtc_config`, {
      ...OPT_OUT,
      timeout: TIMEOUT_MS,
      accountId,
      ...(line === 'secondary' ? { params: { line } } : {}),
    } as AccountScopedRequestConfig)
    .catch(error => {
      // A server without the route has no converter.
      if (getHttpStatus(error) === 404) return { data: { enabled: false } as const };
      throw error;
    });
  if (data?.enabled === false) {
    return { config: { enabled: false }, validUntil: Date.now() + RTC_DISABLED_TTL_MS };
  }
  if (!data?.enabled || !data.ice_servers?.length) {
    throw new Error('The server returned no ICE servers');
  }
  return {
    config: { enabled: true, iceServers: data.ice_servers },
    // Without an expiry, it is not reused.
    validUntil: (data.expires_at ?? 0) * 1000 - RTC_CONFIG_MARGIN_MS,
  };
};

/** The body with this device's id, or without it when it cannot be read. */
const withDeviceId = async <T extends object>(body: T): Promise<T & { device_id?: string }> => {
  const deviceId = await getSubscriptionDeviceId().catch(() => undefined);
  return deviceId ? { ...body, device_id: deviceId } : body;
};

const postCallAction = async (
  action: 'pre_accept' | 'accept' | 'pass' | 'terminate',
  inboxId: number,
  body: { call_id: string; sdp?: string },
  accountId?: number,
): Promise<unknown> => {
  // Tells the server not to send this device the push that stops the others from ringing.
  const data = await withDeviceId(body);
  const response = await apiService.post(`inboxes/${inboxId}/whatsapp_calls/${action}`, data, {
    ...OPT_OUT,
    timeout: action === 'pre_accept' ? PRE_ACCEPT_TIMEOUT_MS : TIMEOUT_MS,
    ...(accountId ? { accountId } : {}),
  });
  return response.data;
};

type ConnectOptions = {
  // Only for Meta; without it the call goes through ZuckZap, whose offer goes later.
  sdp?: string;
  line: CallLine;
  accountId: number;
};

/** Without a `line`, for callers that do not know lines: they could not show an alternate. */
const postConnect = async (
  conversationDisplayId: number,
  { sdp, line, accountId }: Omit<ConnectOptions, 'line'> & { line?: CallLine },
): Promise<ArqosConnectResult> => {
  const provider = sdp === undefined ? 'wzz' : 'meta';
  // With it, the server checks for a free line of the converter before it dials.
  const payload = await withDeviceId({
    ...(line ? { line, supports_alternate: true } : {}),
    ...(sdp === undefined ? {} : { sdp }),
  });
  // Never repeated: an older server could dial twice.
  const { data, status } = await apiService.post<ArqosConnectResponse>(
    `conversations/${conversationDisplayId}/whatsapp_calls/connect`,
    payload,
    { ...OPT_OUT, timeout: CONNECT_TIMEOUT_MS, accountId } as AccountScopedRequestConfig,
  );
  if (status === 202 || data.permission_required) {
    const result = { kind: 'permission_required', inboxId: data.inbox_id } as const;
    if (!line) return result;
    return {
      ...result,
      line: data.line === 'secondary' ? 'secondary' : 'primary',
      // An older server does not say it: it always sends the request. With an alternate, even one
      // this app does not know, nothing was sent.
      requested: data.permission_requested ?? !data.alternate,
      alternate: alternateOf(data.alternate),
    };
  }
  if (!data.call_id) throw new Error('The server returned no call id');
  const call = { callId: data.call_id, inboxId: data.inbox_id };
  // An older server ignores the line and calls by the primary.
  const isOtherLine = line !== undefined && (data.line ?? 'primary') !== line;
  if (isOtherLine || data.provider !== provider) return { kind: 'other_provider', ...call };
  const hasPickupEvent = data[ARQOS_PICKUP.responseFlag] === true;
  return {
    kind: 'ringing',
    ...call,
    ...(line ? { line, provider } : {}),
    ...(hasPickupEvent ? { hasPickupEvent } : {}),
  };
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

  /** @deprecated Calls by Meta without naming a line. */
  static async connect(
    conversationDisplayId: number,
    sdp: string,
    accountId: number,
  ): Promise<ArqosConnectResult>;
  /**
   * Calls the contact of a conversation (its display id) by a line of the inbox: by Meta with this
   * device's SDP offer, by ZuckZap without one, which goes later with `rtcOffer`.
   */
  static async connect(
    conversationDisplayId: number,
    options: ConnectOptions,
  ): Promise<ArqosConnectResult>;
  static async connect(
    conversationDisplayId: number,
    options: ConnectOptions | string,
    accountId?: number,
  ): Promise<ArqosConnectResult> {
    return postConnect(
      conversationDisplayId,
      typeof options === 'string' ? { sdp: options, accountId: accountId! } : options,
    );
  }

  /** @deprecated Calls by ZuckZap without naming a line. */
  static async connectRtc(
    conversationDisplayId: number,
    accountId: number,
  ): Promise<ArqosConnectResult> {
    return postConnect(conversationDisplayId, { accountId });
  }

  /** Asks the contact to allow calls by a line. Never repeated: each one is a message to them. */
  static async requestPermission(
    conversationDisplayId: number,
    line: CallLine,
    accountId: number,
  ): Promise<ArqosPermissionStatus> {
    const { data } = await apiService.post<{
      permission_requested?: boolean;
      permission_status?: string;
    }>(`conversations/${conversationDisplayId}/whatsapp_calls/request_permission`, { line }, {
      ...OPT_OUT,
      timeout: CONNECT_TIMEOUT_MS,
      accountId,
    } as AccountScopedRequestConfig);
    if (data?.permission_status === 'approved') return 'approved';
    if (!data?.permission_requested) throw new Error('The server did not request the permission');
    return 'requested';
  }

  /**
   * The converter of an inbox's line and its ICE servers, kept until close to their expiry; that
   * there is none is kept for 2 hours.
   */
  static async rtcConfig(
    inboxId: number,
    accountId: number,
    line: CallLine = 'primary',
  ): Promise<ArqosRtcConfig> {
    const key = `${accountId}:${inboxId}${line === 'secondary' ? ':secondary' : ''}`;
    const known = rtcConfigs.get(key);
    if (known && Date.now() < known.validUntil) return known.config;

    const request = requestRtcConfig(inboxId, accountId, line);
    // While the request is open, other callers wait for it.
    const entry: RtcConfigEntry = {
      config: request.then(({ config }) => config),
      validUntil: Infinity,
    };
    rtcConfigs.set(key, entry);
    try {
      entry.validUntil = (await request).validUntil;
    } catch {
      // After a reset, the key may already belong to a newer request.
      if (rtcConfigs.get(key) === entry) rtcConfigs.delete(key);
    }
    return entry.config;
  }

  /** Forgets the converters and their credentials, as on logout. */
  static resetRtcConfig(): void {
    rtcConfigs.clear();
  }

  /**
   * Sends this device's SDP offer to the converter and returns the answer. An unsettled request is
   * repeated while `canRetry` allows it; the server knows the repetition by its `offer_id`, which
   * the caller must give to send the same offer again on its own.
   * `deadline` (epoch ms) limits it all: no attempt starts after it or waits past it, and an
   * answer that still arrives later rejects as `unsettled`.
   * An aborted `signal` cancels the open request, which is not repeated.
   */
  static async rtcOffer(
    inboxId: number,
    callId: string,
    sdp: string,
    accountId: number | undefined,
    deadline: number,
    canRetry: () => boolean = () => true,
    offerId: string = randomUUID(),
    signal?: AbortSignal,
  ): Promise<string> {
    // Required here: `accept` finds the connection by the same device.
    const deviceId = await getSubscriptionDeviceId();
    const isExpired = () => Date.now() >= deadline;
    const send = () =>
      apiService.post<ArqosRtcOfferResponse>(
        `inboxes/${inboxId}/whatsapp_calls/rtc_offer`,
        { call_id: callId, sdp, device_id: deviceId, offer_id: offerId },
        {
          ...OPT_OUT,
          // Rounded up, because a timeout of 0 means no limit.
          timeout: Math.min(TIMEOUT_MS, Math.ceil(deadline - Date.now())),
          ...(accountId ? { accountId } : {}),
          ...(signal ? { signal } : {}),
        },
      );
    const sendUntilSettled = async (attemptsLeft: number): ReturnType<typeof send> => {
      try {
        return await send();
      } catch (error) {
        const isWanted = () => !isExpired() && canRetry();
        if (attemptsLeft <= 1 || !isUnsettledRtcRequest(error) || !isWanted()) throw error;
        await new Promise(resolve => setTimeout(resolve, RTC_OFFER_RETRY_DELAY_MS));
        if (!isWanted()) throw error;
        return sendUntilSettled(attemptsLeft - 1);
      }
    };
    if (isExpired()) throw new Error('No time left to send the offer');
    const { data } = await sendUntilSettled(RTC_OFFER_ATTEMPTS);
    // The system may have held the app, and with it the timeout.
    if (isExpired()) throw new Error('The answer to the offer came too late');
    if (data?.offer_id !== offerId || !data.sdp) {
      throw new Error('The server returned no answer to this offer');
    }
    return data.sdp;
  }

  /** The state of a ZuckZap call, for when its events may have been lost. */
  static async rtcStatus(
    inboxId: number,
    callId: string,
    accountId?: number,
  ): Promise<ArqosRtcCallState> {
    const { data } = await apiService.get<{ state?: string }>(
      `inboxes/${inboxId}/whatsapp_calls/status`,
      {
        ...OPT_OUT,
        params: { call_id: callId },
        timeout: TIMEOUT_MS,
        ...(accountId ? { accountId } : {}),
      },
    );
    const state = ARQOS_RTC_CALL_STATES.find(known => known === data?.state);
    if (!state) throw new Error('The server returned no known call state');
    return state;
  }

  /** `accept` of a ZuckZap call: claims it, and tells if the converter has this device's audio. */
  static async acceptRtc(
    inboxId: number,
    callId: string,
    accountId?: number,
  ): Promise<ArqosRtcState> {
    const data = await postCallAction('accept', inboxId, { call_id: callId }, accountId);
    return (data as { rtc?: unknown } | null | undefined)?.rtc === 'none' ? 'none' : 'active';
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
