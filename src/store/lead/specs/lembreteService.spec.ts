import { apiService } from '@/services/APIService';

import { LembreteService, recusaDoLembrete } from '../lembreteService';

jest.mock('@/services/APIService', () => ({
  apiService: { get: jest.fn(), post: jest.fn(), delete: jest.fn() },
}));

const URL = 'conversations/42/lembrete';
const CONFIG = { skipGlobalErrorHandler: true, timeout: 20_000 };
const get = apiService.get as jest.Mock;
const refusal = (status: number, data: unknown) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });

beforeEach(() => jest.clearAllMocks());

describe('LembreteService', () => {
  it('reads the deadline and the current reminder', async () => {
    const data = {
      prazo: { tipo: 'prazo', em: '2026-12-30T17:00:00Z' },
      lembrete: { quando: '2026-12-31T12:00:00Z', nota: 'ligar' },
    };
    get.mockResolvedValueOnce({ data });

    await expect(LembreteService.get(42)).resolves.toEqual(data);
    expect(get).toHaveBeenCalledWith(URL, CONFIG);
  });

  it.each([{}, { prazo: null, lembrete: null }, '', null])(
    'answered with %j, there is neither',
    async data => {
      get.mockResolvedValueOnce({ data });
      await expect(LembreteService.get(42)).resolves.toEqual({ prazo: null, lembrete: null });
    },
  );

  it('saves the date and the note', async () => {
    const body = { quando: '2026-12-30T12:00:00.000Z', nota: 'mandar a tabela' };
    await LembreteService.save(42, body);
    expect(apiService.post).toHaveBeenCalledWith(URL, body, CONFIG);
  });

  it('names the account of each request, when told', async () => {
    const config = { ...CONFIG, accountId: 3 };
    const body = { quando: '2026-12-30T12:00:00.000Z', nota: '' };
    get.mockResolvedValueOnce({ data: {} });
    await LembreteService.get(42, 3);
    await LembreteService.save(42, body, 3);
    await LembreteService.remove(42, 3);
    expect(get).toHaveBeenCalledWith(URL, config);
    expect(apiService.post).toHaveBeenCalledWith(URL, body, config);
    expect(apiService.delete).toHaveBeenCalledWith(URL, config);
  });

  it('removes the reminder', async () => {
    await LembreteService.remove(42);
    expect(apiService.delete).toHaveBeenCalledWith(URL, CONFIG);
  });
});

describe('recusaDoLembrete', () => {
  it('gives the code and the sentence of a refusal, even of an unknown code', () => {
    const data = { code: 'CODIGO_NOVO', error: 'Fale com o cliente primeiro.' };
    expect(recusaDoLembrete(refusal(422, data))).toEqual({
      code: 'CODIGO_NOVO',
      frase: 'Fale com o cliente primeiro.',
    });
  });

  it.each([
    { code: 'NAO_E_DONO' },
    { code: 'NAO_E_DONO', error: 'nao_e_dono' },
    { code: 'NAO_E_DONO', error: 'NAO_E_DONO' },
  ])('never takes a bare code for a sentence: %j', data => {
    expect(recusaDoLembrete(refusal(422, data))).toEqual({ code: 'NAO_E_DONO', frase: null });
  });

  it.each([
    ['no answer', new Error('Network Error')],
    ['a server failure', refusal(500, { error: 'Internal Server Error', code: 'X' })],
    ['a role refusal', refusal(401, { error: 'You are not authorized to do this action' })],
    ['a 422 that is not an object', refusal(422, '<html>')],
  ])('%s is not a refusal', (_, error) => {
    expect(recusaDoLembrete(error)).toBeNull();
  });
});
