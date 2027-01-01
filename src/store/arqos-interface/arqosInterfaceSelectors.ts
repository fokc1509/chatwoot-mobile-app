import { ARQOS_LEADS_ENABLED } from '@/constants/arqos';
import type { ArqosInterfaceState } from './arqosInterfaceTypes';

// Minimal views of the root state. Using RootState here would make the store type depend on
// itself (the slice imports the thunk, which reads the key).
export interface InterfaceKeyState {
  auth: { user: { id: number; account_id: number } | null };
  settings: { installationUrl: string };
}

interface InterfaceRootState extends InterfaceKeyState {
  arqosInterface: ArqosInterfaceState;
}

/** Access and preference belong to one user, in one account of one server. */
export const interfaceKey = (state: InterfaceKeyState): string | null => {
  const { user } = state.auth;
  return user ? `${state.settings.installationUrl}|${user.id}|${user.account_id}` : null;
};

/** The server lets this user use the new interface, so Settings offers it. */
export const selectPodeUsarNova = (state: InterfaceRootState): boolean => {
  const key = interfaceKey(state);
  return ARQOS_LEADS_ENABLED && key !== null && (state.arqosInterface.access[key] ?? false);
};

/** The new interface is on: allowed by the server and chosen by the user. */
export const selectNovaInterface = (state: InterfaceRootState): boolean => {
  const key = interfaceKey(state);
  return (
    selectPodeUsarNova(state) && key !== null && (state.arqosInterface.preference[key] ?? false)
  );
};
