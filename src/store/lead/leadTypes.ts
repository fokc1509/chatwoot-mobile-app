// Shapes returned by the cw-arqos `arqos/meus_leads` API. Keys are kept in snake_case,
// exactly as the server sends them. Codes (`coluna`, `motivo`, `etapa`…) are plain strings:
// the server may send one this version does not know.

export interface LeadVisita {
  quando: string;
  status: string | null;
  pre_reserva: boolean;
}

/** When the lead is taken from a silent broker, and where it goes. */
export interface LeadRetomar {
  desde: string | null;
  devolve_em: string | null;
  destino: string | null;
}

export interface LeadFala {
  texto: string | null;
  de: string;
  em: string;
}

/** Until when the broker must talk to the lead. */
export interface Prazo {
  tipo: string;
  em: string;
}

export interface LeadLembrete {
  quando: string;
  nota: string | null;
  prazo: Prazo | null;
}

export interface Lead {
  id: number;
  display_id: number;
  coluna: string;
  subgrupo: string | null;
  motivo: string | null;
  etapa: string;
  /** Situation in the CRM, only while `etapa` is `proposta`. */
  negociacao: string | null;
  parado_em: string | null;
  nome: string | null;
  empreendimento: string | string[] | null;
  /** First unanswered message or, before the lead writes, when it reached the broker. */
  espera_desde: string | null;
  espera_resposta: boolean;
  supervisao_respondeu: boolean;
  adiado_ate: string | null;
  /** When a lead waiting for a launch comes back. Left out by a server older than the field. */
  lancamento_ate?: string | null;
  visita: LeadVisita | null;
  visita_vencida: boolean;
  visita_atrasada: boolean;
  visita_sem_confirmacao: boolean;
  retomar: LeadRetomar | null;
  ultima_fala: LeadFala | null;
  com_ia_desde: string | null;
  pedido_pendente: string | null;
  pode_abrir: boolean;
  em_corrida: boolean;
  lembrete: LeadLembrete | null;
  /** Unix seconds, with fraction. */
  atualizada_em: number;
}

export interface Vendido {
  display_id: number;
  nome: string | null;
  /** A list attribute arrives as JSON text; `empreendimentoDe` reads it. */
  empreendimento: string | null;
  vendido_em: string;
}
