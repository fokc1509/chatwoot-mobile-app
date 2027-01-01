import { createAsyncThunk } from '@reduxjs/toolkit';

import { ARQOS_LEADS_ENABLED } from '@/constants/arqos';
import { getHttpStatus } from '@/utils/httpUtils';
import { isPermissionDenied } from '@/utils/unauthorized';
import { interfaceKey, type InterfaceKeyState } from './arqosInterfaceSelectors';
import { ArqosInterfaceService } from './arqosInterfaceService';

export interface ArqosInterfaceAccessPayload {
  /** Key of the user and account that asked, which may no longer be the current one. */
  key: string;
  podeUsar: boolean;
}

// A 404 is a server without the route.
const isRefusal = (error: unknown): boolean =>
  isPermissionDenied(error) || getHttpStatus(error) === 404;

export const arqosInterfaceActions = {
  /**
   * Asks whether the user may use the new interface. A refusal is an answer too; any other
   * failure rejects, and the last answer stays.
   */
  checkAccess: createAsyncThunk<ArqosInterfaceAccessPayload, void>(
    'arqosInterface/checkAccess',
    async (_, { getState }) => {
      // Never null here: see `condition`.
      const key = interfaceKey(getState() as InterfaceKeyState) as string;
      try {
        const { pode_usar } = await ArqosInterfaceService.acesso();
        // A 200 that is not the server's answer, such as a page of a proxy.
        if (typeof pode_usar !== 'boolean') throw new Error('Unexpected access answer');
        return { key, podeUsar: pode_usar };
      } catch (error) {
        if (isRefusal(error)) return { key, podeUsar: false };
        throw error;
      }
    },
    {
      condition: (_, { getState }) =>
        ARQOS_LEADS_ENABLED && interfaceKey(getState() as InterfaceKeyState) !== null,
    },
  ),
};
