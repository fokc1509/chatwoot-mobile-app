import { apiService } from '@/services/APIService';

import { ArqosInterfaceService } from '../arqosInterfaceService';

jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn() } }));

it('asks the server for the access and opts out of global error handling', async () => {
  const data = { pode_usar: true, supervisao: false, inbox_id: 5 };
  (apiService.get as jest.Mock).mockResolvedValueOnce({ data });

  await expect(ArqosInterfaceService.acesso()).resolves.toEqual(data);

  expect(apiService.get).toHaveBeenCalledWith('arqos/meus_leads/acesso', {
    skipGlobalErrorHandler: true,
  });
});
