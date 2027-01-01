/** Answer of `GET arqos/meus_leads/acesso`. */
export interface ArqosInterfaceAcessoResponse {
  pode_usar: boolean;
  supervisao: boolean;
  /** Commercial inbox; sent only to the supervision, never to an ordinary broker. */
  inbox_id?: number | null;
}

/** Both records are indexed by `interfaceKey`: server, user and account. */
export interface ArqosInterfaceState {
  /** Last answer of the server on who may use the new interface. */
  access: Record<string, boolean>;
  /** The user's choice on this device; absent means off. */
  preference: Record<string, boolean>;
}
