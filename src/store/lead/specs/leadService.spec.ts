import { apiService } from '@/services/APIService';

import { LeadService } from '../leadService';

jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn() } }));

it('asks for the list with a time limit and without the global error toast', async () => {
  const data = { leads: [], vendidos: [], meta: { total: 0, gerado_em: '2026-12-26T12:00:00Z' } };
  (apiService.get as jest.Mock).mockResolvedValueOnce({ data });

  await expect(LeadService.list()).resolves.toEqual(data);

  expect(apiService.get).toHaveBeenCalledWith('arqos/meus_leads', {
    skipGlobalErrorHandler: true,
    timeout: 20_000,
  });
});
