import type { LeadEvent } from './leadReload';
import type { LeadsState } from './leadSlice';
import type { Lead, Vendido } from './leadTypes';

// Minimal views of the root state. Using RootState here would make the store type depend on itself.
interface LeadsRootState {
  leads: LeadsState;
}

interface LeadsUserState extends LeadsRootState {
  auth: { user: { id: number } | null };
}

export const selectLeads = (state: LeadsRootState): Lead[] => state.leads.leads;
export const selectVendidos = (state: LeadsRootState): Vendido[] => state.leads.vendidos;
/** The account of the list. It may be another than the user's: see `forAccount` in the slice. */
export const selectLeadsAccountId = (state: LeadsRootState): number | null => state.leads.accountId;
export const selectLeadsGeradoEm = (state: LeadsRootState): string | null => state.leads.geradoEm;
export const selectLeadsStatus = (state: LeadsRootState): LeadsState['status'] =>
  state.leads.status;

/** The id of a link or of a push may come as text. */
export const selectLeadByDisplayId = (
  state: LeadsRootState,
  id: number | string,
): Lead | undefined => state.leads.leads.find(lead => lead.display_id === Number(id));

/** The socket brings the whole inbox: only a lead of the list or a conversation of the user counts. */
export const selectLeadEventMatters = (
  state: LeadsUserState,
  { displayId, assigneeIds }: LeadEvent,
): boolean => {
  const { user } = state.auth;
  return (
    selectLeadByDisplayId(state, displayId) !== undefined ||
    (user !== null && assigneeIds.includes(user.id))
  );
};
