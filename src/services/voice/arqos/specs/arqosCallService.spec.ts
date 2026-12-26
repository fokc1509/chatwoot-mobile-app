import { apiService } from '@/services/APIService';

import { getSubscriptionDeviceId } from '@/utils/subscriptionDeviceId';

import { ArqosCallService } from '../arqosCallService';

jest.mock('@/services/APIService', () => ({
  apiService: { get: jest.fn(), post: jest.fn() },
}));

jest.mock('@/utils/subscriptionDeviceId', () => ({ getSubscriptionDeviceId: jest.fn() }));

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

    it('posts the offer to the conversation, with 20 seconds and no device', async () => {
      post.mockResolvedValueOnce({
        status: 200,
        data: { call_id: 'c1', conversation_id: 42, inbox_id: 7, provider: 'meta' },
      });
      await expect(connect()).resolves.toEqual({ kind: 'ringing', callId: 'c1', inboxId: 7 });
      expect(post.mock.calls).toEqual([
        [
          'conversations/42/whatsapp_calls/connect',
          { sdp: 'v=0 offer' },
          { ...OPT_OUT, timeout: 20_000, accountId: 5 },
        ],
      ]);
      expect(readDeviceId).not.toHaveBeenCalled();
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
});
