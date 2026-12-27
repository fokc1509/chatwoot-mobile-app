import { apiService } from '@/services/APIService';

import { getSubscriptionDeviceId } from '@/utils/subscriptionDeviceId';

import { classifyArqosRtcError } from '../arqosCallErrors';
import { ArqosCallService } from '../arqosCallService';
import type { CallLine } from '../arqosCallTypes';

jest.mock('@/services/APIService', () => ({
  apiService: { get: jest.fn(), post: jest.fn() },
}));

jest.mock('@/utils/subscriptionDeviceId', () => ({ getSubscriptionDeviceId: jest.fn() }));

let mockUuids = 0;
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => `offer-${++mockUuids}`) }));

const DEVICE = 'br.com.arqos.atendimento:device-1';
const readDeviceId = getSubscriptionDeviceId as jest.Mock;
const get = apiService.get as jest.Mock;
const post = apiService.post as jest.Mock;
const OPT_OUT = { skipGlobalErrorHandler: true };

describe('ArqosCallService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    post.mockResolvedValue({ data: '' });
    readDeviceId.mockReset().mockResolvedValue(DEVICE);
  });

  it('pending() returns the calls as the server sends them', async () => {
    const calls = [{ call_id: 'c1', conversation_id: 42, inbox_id: 7, account_id: 1 }];
    get.mockResolvedValueOnce({ data: { calls } });

    await expect(ArqosCallService.pending()).resolves.toEqual(calls);

    expect(get).toHaveBeenCalledWith('whatsapp_calls/pending', {
      ...OPT_OUT,
      timeout: 8_000,
    });
  });

  it('pending() asks the account it is given', async () => {
    get.mockResolvedValueOnce({ data: { calls: [] } });
    await ArqosCallService.pending(5);
    expect(get).toHaveBeenCalledWith('whatsapp_calls/pending', {
      ...OPT_OUT,
      accountId: 5,
      timeout: 8_000,
    });
  });

  it('preAccept() posts the call id and the SDP answer', async () => {
    await expect(ArqosCallService.preAccept(7, 'c1', 'v=0 answer')).resolves.toBeUndefined();

    expect(post).toHaveBeenCalledWith(
      'inboxes/7/whatsapp_calls/pre_accept',
      { call_id: 'c1', sdp: 'v=0 answer', device_id: DEVICE },
      { ...OPT_OUT, timeout: 10_000 },
    );
  });

  it.each(['accept', 'pass', 'terminate'] as const)(
    '%s() posts the call id and the device',
    async action => {
      await expect(ArqosCallService[action](7, 'c1')).resolves.toBeUndefined();

      expect(post).toHaveBeenCalledWith(
        `inboxes/7/whatsapp_calls/${action}`,
        { call_id: 'c1', device_id: DEVICE },
        { ...OPT_OUT, timeout: 8_000 },
      );
    },
  );

  it.each(['preAccept', 'accept', 'pass', 'terminate'] as const)(
    '%s() goes without the device when its id cannot be read',
    async action => {
      readDeviceId.mockRejectedValueOnce(new Error('unavailable'));
      await ArqosCallService[action](7, 'c1', 'sdp' as never);
      expect(post).toHaveBeenCalledTimes(1);
      expect(post.mock.calls[0][1]).not.toHaveProperty('device_id');
    },
  );

  it('does not name the device when it only reads', async () => {
    get.mockResolvedValue({ data: { calls: [] } });
    await ArqosCallService.pending(5);
    await ArqosCallService.callState(42, 5);
    expect(readDeviceId).not.toHaveBeenCalled();
  });

  it('addresses the account of the call when it is given', async () => {
    const config = { ...OPT_OUT, accountId: 5, timeout: 8_000 };

    await ArqosCallService.preAccept(7, 'c1', 'sdp', 5);
    await ArqosCallService.accept(7, 'c1', 5);
    await ArqosCallService.pass(7, 'c1', 5);
    await ArqosCallService.terminate(7, 'c1', 5);

    expect(post.mock.calls.map(call => call[2])).toEqual([
      { ...config, timeout: 10_000 },
      config,
      config,
      config,
    ]);
  });

  it('callState() reads the call kept in the conversation', async () => {
    const attributes = { call_sid: 'c1', call_status: 'in-progress', call_agent_id: 1 };
    get.mockResolvedValueOnce({
      data: { id: 42, inbox_id: 7, additional_attributes: attributes },
    });

    await expect(ArqosCallService.callState(42, 5)).resolves.toEqual({
      ...attributes,
      inbox_id: 7,
    });

    expect(get).toHaveBeenCalledWith('conversations/42', {
      ...OPT_OUT,
      accountId: 5,
      timeout: 8_000,
    });
  });

  it('lets the caller handle a failure', async () => {
    const error = { response: { status: 409 } };
    post.mockRejectedValueOnce(error);

    await expect(ArqosCallService.preAccept(7, 'c1', 'sdp')).rejects.toBe(error);
  });

  describe('connect()', () => {
    const connect = () => ArqosCallService.connect(42, 'v=0 offer', 5);

    it('posts the offer to the conversation, with this device and 20 seconds', async () => {
      post.mockResolvedValueOnce({
        status: 200,
        data: { call_id: 'c1', conversation_id: 42, inbox_id: 7, provider: 'meta' },
      });
      await expect(connect()).resolves.toEqual({ kind: 'ringing', callId: 'c1', inboxId: 7 });
      expect(post.mock.calls).toEqual([
        [
          'conversations/42/whatsapp_calls/connect',
          { sdp: 'v=0 offer', device_id: DEVICE },
          { ...OPT_OUT, timeout: 20_000, accountId: 5 },
        ],
      ]);
    });

    it('calls without the device when its id cannot be read', async () => {
      readDeviceId.mockRejectedValue(new Error('no id'));
      post.mockResolvedValueOnce({
        status: 200,
        data: { call_id: 'c1', inbox_id: 7, provider: 'meta' },
      });
      await expect(connect()).resolves.toMatchObject({ kind: 'ringing' });
      expect(post.mock.calls[0][1]).toStrictEqual({ sdp: 'v=0 offer' });
    });

    it.each([
      [true, { hasPickupEvent: true }],
      [false, {}],
    ])('tells if the server will say when the contact picks up (%p)', async (flag, expected) => {
      post.mockResolvedValueOnce({
        status: 200,
        data: { call_id: 'c1', inbox_id: 7, provider: 'meta', pickup_event: flag },
      });
      await expect(connect()).resolves.toStrictEqual({
        kind: 'ringing',
        callId: 'c1',
        inboxId: 7,
        ...expected,
      });
    });

    it('tells when the contact has to allow the call first', async () => {
      post.mockResolvedValueOnce({
        status: 202,
        data: { permission_required: true, conversation_id: 42, inbox_id: 7 },
      });
      await expect(connect()).resolves.toEqual({ kind: 'permission_required', inboxId: 7 });
    });

    it.each([['wzz'], [undefined]])('tells a call placed through %p apart', async provider => {
      post.mockResolvedValueOnce({ status: 200, data: { call_id: 'c1', inbox_id: 7, provider } });
      await expect(connect()).resolves.toEqual({
        kind: 'other_provider',
        callId: 'c1',
        inboxId: 7,
      });
    });

    it('rejects a success without a call id', async () => {
      post.mockResolvedValueOnce({ status: 200, data: { inbox_id: 7 } });
      await expect(connect()).rejects.toThrow();
    });

    it('lets the caller handle a failure', async () => {
      const error = { response: { status: 500 } };
      post.mockRejectedValueOnce(error);
      await expect(connect()).rejects.toBe(error);
    });
  });

  describe('connect() by a line', () => {
    const URL = 'conversations/42/whatsapp_calls/connect';
    const CONFIG = { ...OPT_OUT, timeout: 20_000, accountId: 5 };
    const answer = (data: object, status = 200) =>
      post.mockResolvedValueOnce({ status, data: { conversation_id: 42, inbox_id: 7, ...data } });
    const byMeta = (line: CallLine) =>
      ArqosCallService.connect(42, { sdp: 'v=0 offer', line, accountId: 5 });
    const byWzz = (line: CallLine) => ArqosCallService.connect(42, { line, accountId: 5 });

    it.each(['primary', 'secondary'] as const)('calls by the %s line of Meta', async line => {
      answer({ call_id: 'c1', line, provider: 'meta', pickup_event: true });
      await expect(byMeta(line)).resolves.toStrictEqual({
        kind: 'ringing',
        callId: 'c1',
        inboxId: 7,
        line,
        provider: 'meta',
        hasPickupEvent: true,
      });
      expect(post.mock.calls).toStrictEqual([
        [URL, { line, supports_alternate: true, sdp: 'v=0 offer', device_id: DEVICE }, CONFIG],
      ]);
    });

    it.each(['primary', 'secondary'] as const)('calls by the %s line of ZuckZap', async line => {
      answer({ call_id: 'c1', line, provider: 'wzz' });
      await expect(byWzz(line)).resolves.toStrictEqual({
        kind: 'ringing',
        callId: 'c1',
        inboxId: 7,
        line,
        provider: 'wzz',
      });
      expect(post.mock.calls).toStrictEqual([
        [URL, { line, supports_alternate: true, device_id: DEVICE }, CONFIG],
      ]);
    });

    it('calls without the device when its id cannot be read', async () => {
      readDeviceId.mockRejectedValue(new Error('no id'));
      answer({ call_id: 'c1', line: 'secondary', provider: 'wzz' });
      await expect(byWzz('secondary')).resolves.toMatchObject({ kind: 'ringing' });
      expect(post.mock.calls[0][1]).toStrictEqual({ line: 'secondary', supports_alternate: true });
    });

    it('reads a call without a line, of an older server, as the primary', async () => {
      answer({ call_id: 'c1', provider: 'meta' });
      await expect(byMeta('primary')).resolves.toMatchObject({ kind: 'ringing', line: 'primary' });
    });

    it.each<[string, CallLine, object]>([
      ['by the primary when it ignored the line', 'secondary', { provider: 'wzz' }],
      ['by the line not asked for', 'primary', { line: 'secondary', provider: 'wzz' }],
      ['by an unknown line', 'primary', { line: 'third', provider: 'wzz' }],
      ['through another provider', 'primary', { line: 'primary', provider: 'meta' }],
    ])('tells apart a call placed %s', async (_name, line, data) => {
      answer({ call_id: 'c1', ...data });
      await expect(byWzz(line)).resolves.toStrictEqual({
        kind: 'other_provider',
        callId: 'c1',
        inboxId: 7,
      });
    });

    const OFFER = { line: 'secondary', provider: 'wzz' };
    it.each<[string, object, object]>([
      [
        'an older server, which sent the request',
        { permission_required: true },
        { line: 'primary', requested: true, alternate: null },
      ],
      [
        'the request sent',
        { line: 'primary', permission_requested: true, alternate: null },
        { line: 'primary', requested: true, alternate: null },
      ],
      [
        'the request that failed',
        { line: 'primary', permission_requested: false, alternate: null },
        { line: 'primary', requested: false, alternate: null },
      ],
      [
        'the alternate offered, with nothing sent',
        { line: 'primary', permission_requested: false, alternate: OFFER },
        { line: 'primary', requested: false, alternate: OFFER },
      ],
      [
        'the alternate offered without telling that nothing was sent',
        { alternate: OFFER },
        { line: 'primary', requested: false, alternate: OFFER },
      ],
      [
        'an unknown alternate',
        { alternate: { line: 'third', provider: 'wzz' } },
        { line: 'primary', requested: false, alternate: null },
      ],
    ])('reads a 202 with %s', async (_name, data, expected) => {
      answer(data, 202);
      await expect(byMeta('primary')).resolves.toStrictEqual({
        kind: 'permission_required',
        inboxId: 7,
        ...expected,
      });
    });

    it('reads a 202 of the secondary', async () => {
      answer({ line: 'secondary', permission_requested: true, alternate: null }, 202);
      await expect(byMeta('secondary')).resolves.toMatchObject({ line: 'secondary' });
    });

    it('sends the request only once, and lets the caller handle a failure', async () => {
      const error = { response: { status: 503 } };
      post.mockRejectedValue(error);
      await expect(byWzz('primary')).rejects.toBe(error);
      expect(post).toHaveBeenCalledTimes(1);
    });

    it('rejects a success without a call id', async () => {
      answer({ line: 'primary', provider: 'wzz' });
      await expect(byWzz('primary')).rejects.toThrow();
    });
  });

  describe('requestPermission()', () => {
    it.each(['primary', 'secondary'] as const)('asks for the %s line', async line => {
      post.mockResolvedValueOnce({
        data: { permission_requested: true, line, permission_status: 'requested' },
      });
      await expect(ArqosCallService.requestPermission(42, line, 5)).resolves.toBe('requested');
      expect(post.mock.calls).toStrictEqual([
        [
          'conversations/42/whatsapp_calls/request_permission',
          { line },
          { ...OPT_OUT, timeout: 20_000, accountId: 5 },
        ],
      ]);
    });

    it.each([
      [{ permission_requested: true, permission_status: 'approved' }, 'approved'],
      [{ permission_requested: true }, 'requested'],
    ])('reads %j as %s', async (data, expected) => {
      post.mockResolvedValueOnce({ data });
      await expect(ArqosCallService.requestPermission(42, 'primary', 5)).resolves.toBe(expected);
    });

    it.each([[{}], [''], [{ permission_requested: false }]])('rejects the body %j', async data => {
      post.mockResolvedValueOnce({ data });
      await expect(ArqosCallService.requestPermission(42, 'primary', 5)).rejects.toThrow();
    });

    it('sends the request only once, and lets the caller handle a failure', async () => {
      const error = { response: { status: 422 } };
      post.mockRejectedValue(error);
      await expect(ArqosCallService.requestPermission(42, 'primary', 5)).rejects.toBe(error);
      expect(post).toHaveBeenCalledTimes(1);
    });
  });

  describe('rtcConfig()', () => {
    const NOW = 1_800_000_000_000;
    const MINUTE = 60_000;
    const ICE = [{ urls: ['turn:turn.example:3478'], username: 'user', credential: 'secret' }];
    const enabled = (expiresInMs = 120 * MINUTE) => ({
      data: { enabled: true, ice_servers: ICE, expires_at: (Date.now() + expiresInMs) / 1000 },
    });

    beforeEach(() => {
      jest.useFakeTimers({ now: NOW });
      ArqosCallService.resetRtcConfig();
      get.mockReset().mockImplementation(async () => enabled());
    });

    afterEach(() => jest.useRealTimers());

    it('asks the inbox, with 8 seconds and the account, and maps the servers', async () => {
      await expect(ArqosCallService.rtcConfig(7, 5)).resolves.toEqual({
        enabled: true,
        iceServers: ICE,
      });
      expect(get.mock.calls).toEqual([
        ['inboxes/7/whatsapp_calls/rtc_config', { ...OPT_OUT, timeout: 8_000, accountId: 5 }],
      ]);
    });

    it('shares one request between concurrent callers', async () => {
      const [first, second] = await Promise.all([
        ArqosCallService.rtcConfig(7, 5),
        ArqosCallService.rtcConfig(7, 5),
      ]);
      expect(second).toEqual(first);
      expect(get).toHaveBeenCalledTimes(1);
    });

    it('asks again 5 minutes before the credentials expire', async () => {
      await ArqosCallService.rtcConfig(7, 5);
      jest.setSystemTime(NOW + 115 * MINUTE - 1);
      await ArqosCallService.rtcConfig(7, 5);
      expect(get).toHaveBeenCalledTimes(1);

      jest.setSystemTime(NOW + 115 * MINUTE);
      await ArqosCallService.rtcConfig(7, 5);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it.each<[string, () => void]>([
      ['is turned off', () => get.mockResolvedValueOnce({ data: { enabled: false } })],
      ['has no route (404)', () => get.mockRejectedValueOnce({ response: { status: 404 } })],
    ])('remembers for 2 hours a converter that %s, then asks again', async (_name, arrange) => {
      arrange();
      await expect(ArqosCallService.rtcConfig(7, 5)).resolves.toEqual({ enabled: false });
      jest.setSystemTime(NOW + 120 * MINUTE - 1);
      await expect(ArqosCallService.rtcConfig(7, 5)).resolves.toEqual({ enabled: false });
      expect(get).toHaveBeenCalledTimes(1);

      jest.setSystemTime(NOW + 120 * MINUTE);
      await expect(ArqosCallService.rtcConfig(7, 5)).resolves.toMatchObject({ enabled: true });
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('asks again for another account or inbox', async () => {
      await ArqosCallService.rtcConfig(7, 5);
      await ArqosCallService.rtcConfig(7, 6);
      await ArqosCallService.rtcConfig(8, 5);
      expect(get).toHaveBeenCalledTimes(3);
    });

    it('names only the secondary line', async () => {
      const url = 'inboxes/7/whatsapp_calls/rtc_config';
      const config = { ...OPT_OUT, timeout: 8_000, accountId: 5 };
      await ArqosCallService.rtcConfig(7, 5, 'primary');
      await ArqosCallService.rtcConfig(7, 5, 'secondary');
      expect(get.mock.calls).toStrictEqual([
        [url, config],
        [url, { ...config, params: { line: 'secondary' } }],
      ]);
    });

    it('shares the answer of the primary with callers that name no line', async () => {
      await ArqosCallService.rtcConfig(7, 5);
      await ArqosCallService.rtcConfig(7, 5, 'primary');
      expect(get).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['primary', 'secondary'],
      ['secondary', 'primary'],
    ] as const)('does not answer for the other line when the %s has none', async (off, on) => {
      get.mockResolvedValueOnce({ data: { enabled: false } });
      await expect(ArqosCallService.rtcConfig(7, 5, off)).resolves.toEqual({ enabled: false });
      await expect(ArqosCallService.rtcConfig(7, 5, on)).resolves.toMatchObject({ enabled: true });
      await expect(ArqosCallService.rtcConfig(7, 5, off)).resolves.toEqual({ enabled: false });
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('asks again after resetRtcConfig()', async () => {
      await ArqosCallService.rtcConfig(7, 5);
      ArqosCallService.resetRtcConfig();
      await ArqosCallService.rtcConfig(7, 5);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('does not keep an answer that arrives after resetRtcConfig()', async () => {
      let answer: (value: unknown) => void = () => {};
      get.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
      const early = ArqosCallService.rtcConfig(7, 5);
      ArqosCallService.resetRtcConfig();
      answer(enabled());
      await early;
      await ArqosCallService.rtcConfig(7, 5);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('does not keep a failure', async () => {
      const error = { response: { status: 502 } };
      get.mockRejectedValueOnce(error);
      await expect(ArqosCallService.rtcConfig(7, 5)).rejects.toBe(error);
      await expect(ArqosCallService.rtcConfig(7, 5)).resolves.toMatchObject({ enabled: true });
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('returns servers without an expiry, but does not reuse them', async () => {
      get.mockResolvedValue({ data: { enabled: true, ice_servers: ICE } });
      const expected = { enabled: true, iceServers: ICE };
      await expect(ArqosCallService.rtcConfig(7, 5)).resolves.toEqual(expected);
      await expect(ArqosCallService.rtcConfig(7, 5)).resolves.toEqual(expected);
      expect(get).toHaveBeenCalledTimes(2);
    });

    it('rejects every concurrent caller when the shared request fails', async () => {
      const error = { response: { status: 502 } };
      get.mockRejectedValueOnce(error);
      const results = await Promise.allSettled([
        ArqosCallService.rtcConfig(7, 5),
        ArqosCallService.rtcConfig(7, 5),
      ]);
      expect(results).toEqual([
        { status: 'rejected', reason: error },
        { status: 'rejected', reason: error },
      ]);
      expect(get).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['an empty list', { enabled: true, ice_servers: [], expires_at: NOW }],
      ['no list', { enabled: true, expires_at: NOW }],
      ['an unknown body', ''],
    ])('rejects %s and does not keep it', async (_name, data) => {
      get.mockResolvedValueOnce({ data });
      await expect(ArqosCallService.rtcConfig(7, 5)).rejects.toThrow();
      await expect(ArqosCallService.rtcConfig(7, 5)).resolves.toMatchObject({ enabled: true });
    });
  });

  describe('rtcOffer()', () => {
    const httpError = (status: number) => ({ response: { status } });
    const timeout = () => Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
    const answer = async (_url: string, body: { call_id: string; offer_id: string }) => ({
      data: { call_id: body.call_id, sdp: 'v=0 answer', offer_id: body.offer_id },
    });
    const NOW = 1_800_000_000_000;
    const offer = (canRetry?: () => boolean, deadline = NOW + 60_000) =>
      ArqosCallService.rtcOffer(7, 'c1', 'v=0 offer', 5, deadline, canRetry);
    // Runs the waits between attempts.
    const settle = async (request: Promise<string>) => {
      request.catch(() => {});
      await jest.advanceTimersByTimeAsync(1_000);
      return request;
    };
    const offerIds = () => post.mock.calls.map(call => call[1].offer_id);

    beforeEach(() => {
      jest.useFakeTimers({ now: NOW });
      post.mockReset().mockImplementation(answer);
    });

    afterEach(() => jest.useRealTimers());

    it('posts the offer with the device and an offer id, and returns the answer', async () => {
      await expect(offer()).resolves.toBe('v=0 answer');
      expect(post.mock.calls).toEqual([
        [
          'inboxes/7/whatsapp_calls/rtc_offer',
          {
            call_id: 'c1',
            sdp: 'v=0 offer',
            device_id: DEVICE,
            offer_id: expect.stringMatching(/^offer-\d+$/),
          },
          { ...OPT_OUT, timeout: 8_000, accountId: 5 },
        ],
      ]);
    });

    it.each<[string, unknown]>([
      ['a lost connection', new Error('Network Error')],
      ['a timeout', timeout()],
      ...[502, 503, 504, 520, 524].map(
        status => [`a ${status}`, httpError(status)] as [string, unknown],
      ),
    ])('repeats after %s with the same offer id', async (_name, error) => {
      post.mockRejectedValueOnce(error);
      await expect(settle(offer())).resolves.toBe('v=0 answer');
      expect(post).toHaveBeenCalledTimes(2);
      expect(offerIds()[1]).toBe(offerIds()[0]);
    });

    it('gives up after two repetitions, with the last error', async () => {
      const last = timeout();
      post
        .mockRejectedValueOnce(timeout())
        .mockRejectedValueOnce(timeout())
        .mockRejectedValueOnce(last);
      await expect(settle(offer())).rejects.toBe(last);
      expect(post).toHaveBeenCalledTimes(3);
      expect(new Set(offerIds()).size).toBe(1);
    });

    it('waits half a second before it repeats', async () => {
      post.mockRejectedValueOnce(httpError(502));
      const request = offer();
      await jest.advanceTimersByTimeAsync(499);
      expect(post).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
      expect(post).toHaveBeenCalledTimes(2);
      await expect(request).resolves.toBe('v=0 answer');
    });

    it('does not repeat when the caller gives up during the wait', async () => {
      const error = httpError(502);
      let isWanted = true;
      post.mockRejectedValueOnce(error);
      const request = offer(() => isWanted);
      request.catch(() => {});
      await jest.advanceTimersByTimeAsync(499);
      isWanted = false;
      await jest.advanceTimersByTimeAsync(1);
      await expect(request).rejects.toBe(error);
      expect(post).toHaveBeenCalledTimes(1);
    });

    it('does not repeat a request canceled by an account switch', async () => {
      const error = Object.assign(new Error('canceled'), { name: 'CanceledError' });
      post.mockRejectedValueOnce(error);
      await expect(settle(offer())).rejects.toBe(error);
      expect(post).toHaveBeenCalledTimes(1);
    });

    it('passes on the signal it is given, and does not repeat an aborted request', async () => {
      const controller = new AbortController();
      const error = Object.assign(new Error('canceled'), { name: 'CanceledError' });
      post.mockImplementationOnce(async () => {
        controller.abort();
        throw error;
      });
      const { signal } = controller;
      const request = ArqosCallService.rtcOffer(
        7,
        'c1',
        'v=0 offer',
        5,
        NOW + 60_000,
        undefined,
        undefined,
        signal,
      );
      await expect(settle(request)).rejects.toBe(error);
      expect(post).toHaveBeenCalledTimes(1);
      expect(post.mock.calls[0][2].signal).toBe(signal);
    });

    it.each([404, 409, 422, 500, 501, 505, 519, 525, 530])('does not repeat a %i', async status => {
      const error = httpError(status);
      post.mockRejectedValueOnce(error);
      await expect(offer()).rejects.toBe(error);
      expect(post).toHaveBeenCalledTimes(1);
    });

    it('does not repeat when the caller no longer wants it', async () => {
      const error = httpError(502);
      post.mockRejectedValueOnce(error);
      await expect(offer(() => false)).rejects.toBe(error);
      expect(post).toHaveBeenCalledTimes(1);
    });

    describe('with a deadline', () => {
      const after = (ms: number, settle: () => unknown) => async () => {
        jest.setSystemTime(Date.now() + ms);
        return settle();
      };
      const fail = (error: unknown) => () => {
        throw error;
      };

      it('sends nothing once it has passed', async () => {
        const error = await offer(undefined, NOW).catch(reason => reason);
        expect(classifyArqosRtcError(error)).toBe('unsettled');
        expect(post).not.toHaveBeenCalled();
      });

      it('starts no attempt after it, and rejects with the last error', async () => {
        const error = httpError(502);
        post.mockImplementationOnce(after(3_000, fail(error)));
        await expect(offer(undefined, NOW + 3_000)).rejects.toBe(error);
        expect(post).toHaveBeenCalledTimes(1);
      });

      it('gives each attempt no more than the time left', async () => {
        post.mockImplementationOnce(after(8_000, fail(timeout())));
        await expect(settle(offer(undefined, NOW + 10_000))).resolves.toBe('v=0 answer');
        expect(post.mock.calls.map(call => call[2].timeout)).toEqual([8_000, 1_500]);
      });

      it('starts no attempt when it passes during the wait', async () => {
        const error = httpError(502);
        post.mockRejectedValueOnce(error);
        await expect(settle(offer(undefined, NOW + 500))).rejects.toBe(error);
        expect(post).toHaveBeenCalledTimes(1);
      });

      it('reports an answer that arrives after it as unsettled', async () => {
        post.mockImplementationOnce(async (url, body) => {
          jest.setSystemTime(NOW + 3_000);
          return answer(url, body);
        });
        const error = await offer(undefined, NOW + 3_000).catch(reason => reason);
        expect(classifyArqosRtcError(error)).toBe('unsettled');
        expect(post).toHaveBeenCalledTimes(1);
      });

      it('keeps the meaning of a refusal that arrives after it', async () => {
        const error = httpError(409);
        post.mockImplementationOnce(after(3_000, fail(error)));
        await expect(offer(undefined, NOW + 3_000)).rejects.toBe(error);
      });
    });

    it('uses a new offer id each time it is called', async () => {
      await offer();
      await offer();
      expect(offerIds()[1]).not.toBe(offerIds()[0]);
    });

    it('uses the id it is given, to send the same offer again', async () => {
      await expect(
        ArqosCallService.rtcOffer(7, 'c1', 'v=0 offer', 5, NOW + 60_000, () => true, 'mine'),
      ).resolves.toBe('v=0 answer');
      expect(offerIds()).toEqual(['mine']);
    });

    it.each([
      ['the answer to another offer', { sdp: 'v=0 answer', offer_id: 'other' }],
      ['an answer without an offer id', { sdp: 'v=0 answer' }],
    ])('rejects %s without repeating', async (_name, data) => {
      post.mockResolvedValueOnce({ data });
      await expect(offer()).rejects.toThrow();
      expect(post).toHaveBeenCalledTimes(1);
    });

    it('rejects an answer without sdp', async () => {
      post.mockImplementationOnce(async (_url, body) => ({ data: { offer_id: body.offer_id } }));
      await expect(offer()).rejects.toThrow();
      expect(post).toHaveBeenCalledTimes(1);
    });

    it('sends nothing when the device id cannot be read', async () => {
      const error = new Error('unavailable');
      readDeviceId.mockRejectedValueOnce(error);
      await expect(offer()).rejects.toBe(error);
      expect(post).not.toHaveBeenCalled();
    });
  });

  describe('acceptRtc()', () => {
    it('posts the same body as accept()', async () => {
      await ArqosCallService.acceptRtc(7, 'c1', 5);
      await ArqosCallService.accept(7, 'c1', 5);
      expect(post.mock.calls[0]).toEqual([
        'inboxes/7/whatsapp_calls/accept',
        { call_id: 'c1', device_id: DEVICE },
        { ...OPT_OUT, timeout: 8_000, accountId: 5 },
      ]);
      expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
    });

    it.each([
      [{ rtc: 'active' }, 'active'],
      [{ rtc: 'none' }, 'none'],
      [{ rtc: 'other' }, 'active'],
      [{}, 'active'],
      ['', 'active'],
      [null, 'active'],
    ])('reads %j as %s', async (data, expected) => {
      post.mockResolvedValueOnce({ data });
      await expect(ArqosCallService.acceptRtc(7, 'c1')).resolves.toBe(expected);
    });

    it('lets the caller handle a failure', async () => {
      const error = { response: { status: 409 } };
      post.mockRejectedValueOnce(error);
      await expect(ArqosCallService.acceptRtc(7, 'c1')).rejects.toBe(error);
    });
  });

  describe('connectRtc()', () => {
    const connectRtc = () => ArqosCallService.connectRtc(42, 5);

    it('places the call without an offer, with 20 seconds', async () => {
      post.mockResolvedValueOnce({
        status: 200,
        data: {
          call_id: 'c1',
          conversation_id: 42,
          inbox_id: 7,
          provider: 'wzz',
          pickup_event: true,
        },
      });
      await expect(connectRtc()).resolves.toEqual({
        kind: 'ringing',
        callId: 'c1',
        inboxId: 7,
        hasPickupEvent: true,
      });
      expect(post.mock.calls).toEqual([
        [
          'conversations/42/whatsapp_calls/connect',
          { device_id: DEVICE },
          { ...OPT_OUT, timeout: 20_000, accountId: 5 },
        ],
      ]);
    });

    it('calls without the device when its id cannot be read', async () => {
      readDeviceId.mockRejectedValue(new Error('no id'));
      post.mockResolvedValueOnce({
        status: 200,
        data: { call_id: 'c1', inbox_id: 7, provider: 'wzz' },
      });
      await expect(connectRtc()).resolves.toMatchObject({ kind: 'ringing' });
      expect(post.mock.calls[0][1]).toStrictEqual({});
    });

    it.each([[502], [503]])('sends the request only once on a %d', async status => {
      const error = { response: { status, data: { error: 'Ocupado.' } } };
      post.mockRejectedValue(error);
      await expect(connectRtc()).rejects.toBe(error);
      expect(post).toHaveBeenCalledTimes(1);
    });

    it.each([['meta'], [undefined]])('tells a call placed through %p apart', async provider => {
      post.mockResolvedValueOnce({ status: 200, data: { call_id: 'c1', inbox_id: 7, provider } });
      await expect(connectRtc()).resolves.toEqual({
        kind: 'other_provider',
        callId: 'c1',
        inboxId: 7,
      });
    });

    it('rejects a success without a call id', async () => {
      post.mockResolvedValueOnce({ status: 200, data: { inbox_id: 7, provider: 'wzz' } });
      await expect(connectRtc()).rejects.toThrow();
    });
  });

  describe('rtcStatus()', () => {
    it('asks the inbox for the state of the call', async () => {
      get.mockResolvedValueOnce({ data: { state: 'ringing' } });
      await ArqosCallService.rtcStatus(7, 'c1', 5);
      expect(get).toHaveBeenCalledWith('inboxes/7/whatsapp_calls/status', {
        ...OPT_OUT,
        params: { call_id: 'c1' },
        timeout: 8_000,
        accountId: 5,
      });
    });

    it.each(['calling', 'ringing', 'connecting', 'active', 'ended'])('returns %s', async state => {
      get.mockResolvedValueOnce({ data: { state } });
      await expect(ArqosCallService.rtcStatus(7, 'c1')).resolves.toBe(state);
    });

    it.each([[{ state: 'other' }], [{}], ['']])('rejects the unknown body %j', async data => {
      get.mockResolvedValueOnce({ data });
      await expect(ArqosCallService.rtcStatus(7, 'c1')).rejects.toThrow();
    });

    it('lets the caller handle a failure', async () => {
      const error = { response: { status: 404 } };
      get.mockRejectedValueOnce(error);
      await expect(ArqosCallService.rtcStatus(7, 'c1')).rejects.toBe(error);
    });
  });
});
