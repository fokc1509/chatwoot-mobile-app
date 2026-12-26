import { apiService } from '@/services/APIService';

import { ArqosCallService } from '../arqosCallService';

jest.mock('@/services/APIService', () => ({
  apiService: { get: jest.fn(), post: jest.fn() },
}));

const get = apiService.get as jest.Mock;
const post = apiService.post as jest.Mock;
const OPT_OUT = { skipGlobalErrorHandler: true };

describe('ArqosCallService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    post.mockResolvedValue({ data: '' });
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
      { call_id: 'c1', sdp: 'v=0 answer' },
      { ...OPT_OUT, timeout: 10_000 },
    );
  });

  it.each(['accept', 'pass', 'terminate'] as const)('%s() posts the call id', async action => {
    await expect(ArqosCallService[action](7, 'c1')).resolves.toBeUndefined();

    expect(post).toHaveBeenCalledWith(
      `inboxes/7/whatsapp_calls/${action}`,
      { call_id: 'c1' },
      { ...OPT_OUT, timeout: 8_000 },
    );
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
    get.mockResolvedValueOnce({ data: { id: 42, additional_attributes: attributes } });

    await expect(ArqosCallService.callState(42, 5)).resolves.toEqual(attributes);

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
});
