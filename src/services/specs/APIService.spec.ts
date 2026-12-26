import { AxiosError, AxiosRequestConfig, InternalAxiosRequestConfig } from 'axios';

import { apiService, type AccountScopedRequestConfig } from '@/services/APIService';
import { isCanceledError } from '@/utils/httpUtils';
import { showToast } from '@/utils/toastUtils';

const mockDispatch = jest.fn();
let mockAccountId = 1;

jest.mock('@/store/storeAccessor', () => ({
  getStore: () => ({
    dispatch: mockDispatch,
    getState: () => ({
      auth: { headers: null, user: { account_id: mockAccountId } },
      settings: { installationUrl: 'https://example.test/' },
    }),
  }),
}));

jest.mock('@/i18n', () => ({
  t: (key: string) => key,
}));

jest.mock('@/utils/toastUtils', () => ({
  showToast: jest.fn(),
}));

const failingAdapter =
  (status: number, data: unknown = {}) =>
  (config: InternalAxiosRequestConfig): Promise<never> =>
    Promise.reject(
      new AxiosError(
        `Request failed with status code ${status}`,
        'ERR_BAD_RESPONSE',
        config,
        null,
        {
          status,
          statusText: '',
          headers: {},
          config,
          data,
        },
      ),
    );

const requestWith = (status: number, extra: AxiosRequestConfig = {}) =>
  apiService.get('ligacoes', { adapter: failingAdapter(status), ...extra });

it('names the app as Arqos Atendimento to the server', async () => {
  const adapter = jest.fn(async (config: InternalAxiosRequestConfig) => ({
    data: {},
    status: 200,
    statusText: '',
    headers: {},
    config,
  }));
  await apiService.get('ligacoes', { adapter });
  const { headers } = adapter.mock.calls[0][0];
  expect(headers['X-Chatwoot-Client-Name']).toBe('Arqos Atendimento');
  expect(headers['User-Agent']).toMatch(/^Arqos Atendimento\//);
});

describe('APIService response interceptor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAccountId = 1;
  });

  it.each([true, false])(
    'cancels a request whose account was switched away from (skipGlobalErrorHandler: %s)',
    async skipGlobalErrorHandler => {
      const switchThenFail = (config: InternalAxiosRequestConfig) => {
        mockAccountId = 2;
        return failingAdapter(401)(config);
      };
      const error = await apiService
        .get('ligacoes', { adapter: switchThenFail, skipGlobalErrorHandler })
        .catch(e => e);
      expect(isCanceledError(error)).toBe(true);
      expect(mockDispatch).not.toHaveBeenCalled();
      expect(showToast).not.toHaveBeenCalled();
    },
  );

  // The Arqos call requests rely on it: they have no handling for a canceled request.
  it('never cancels a request that names its account', async () => {
    const switchThenFail = (config: InternalAxiosRequestConfig) => {
      mockAccountId = 2;
      return failingAdapter(500)(config);
    };
    const config: AccountScopedRequestConfig = {
      adapter: switchThenFail,
      accountId: 1,
      skipGlobalErrorHandler: true,
    };
    const error = await apiService.post('ligacoes', {}, config).catch(e => e);
    expect(isCanceledError(error)).toBe(false);
    expect(error).toMatchObject({ response: { status: 500 } });
  });

  describe.each([
    ['devise errors', { errors: ['You need to sign in or sign up before continuing.'] }],
    ['a suspended account', { error: 'Account is suspended' }],
    ['an empty body', {}],
  ])('401 with %s', (_name, body) => {
    it.each([undefined, true])(
      'logs out without a toast (skipGlobalErrorHandler: %s)',
      async skipGlobalErrorHandler => {
        await expect(
          requestWith(401, { adapter: failingAdapter(401, body), skipGlobalErrorHandler }),
        ).rejects.toMatchObject({ response: { status: 401 } });
        expect(mockDispatch).toHaveBeenCalledTimes(1);
        expect(mockDispatch).toHaveBeenCalledWith({ type: 'auth/logout' });
        expect(showToast).not.toHaveBeenCalled();
      },
    );
  });

  it('rejects without logout or toast when skipGlobalErrorHandler is set (500)', async () => {
    await expect(requestWith(500, { skipGlobalErrorHandler: true })).rejects.toMatchObject({
      response: { status: 500 },
    });
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('tells the user and keeps the session on a permission refusal', async () => {
    const refusal = { error: 'You are not authorized to do this action' };
    await expect(requestWith(401, { adapter: failingAdapter(401, refusal) })).rejects.toMatchObject(
      { response: { status: 401, data: refusal } },
    );
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith({ message: 'ERRORS.NOT_ALLOWED' });
  });

  it('leaves a permission refusal to the caller when skipGlobalErrorHandler is set', async () => {
    const refusal = { error: 'You are not authorized to do this action' };
    await expect(
      requestWith(401, {
        adapter: failingAdapter(401, refusal),
        skipGlobalErrorHandler: true,
      }),
    ).rejects.toMatchObject({ response: { status: 401 } });
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('still shows the generic toast on 500 without the flag', async () => {
    await expect(requestWith(500)).rejects.toMatchObject({ response: { status: 500 } });
    expect(showToast).toHaveBeenCalledWith({ message: 'ERRORS.COMMON_ERROR' });
    expect(mockDispatch).not.toHaveBeenCalled();
  });
});
