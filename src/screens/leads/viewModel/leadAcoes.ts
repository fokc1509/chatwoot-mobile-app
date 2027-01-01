import type { Lead } from '@/store/lead/leadTypes';

/** The attendance flow of the same name, except for `reabrir` and `lembrar`, which have none. */
export type AcaoId =
  | 'reabrir'
  | 'encerrar'
  | 'agendar'
  | 'retomar'
  | 'lembrar'
  | 'adiar'
  | 'aguardar'
  | 'ia'
  | 'discard';

export interface AcaoDoLead {
  id: AcaoId;
  rotuloKey: string;
  perigo?: true;
}

/** What may be done with the lead, with the cuts and the order of the web's `LeadAcoes.vue`. */
export const acoesDoLead = (lead: Lead): AcaoDoLead[] => {
  // By the state, and not by the group: an overdue visit or a deadline takes the lead out of
  // "Parados" without resuming it.
  const adiado = lead.parado_em === 'adiados';
  const aguardando = lead.parado_em === 'aguardando_lancamento';
  // A parked lead is not parked again. The server refuses the one waiting for a reply.
  const podeParar = !adiado && !aguardando && !lead.espera_resposta;

  const acoes: (AcaoDoLead & { se?: boolean })[] = [
    { id: 'reabrir', rotuloKey: 'REABRIR', se: adiado },
    {
      id: 'encerrar',
      rotuloKey: 'VOLTAR_ATENDIMENTO',
      se: lead.visita_vencida || lead.motivo === 'visita_sem_data',
    },
    { id: 'agendar', rotuloKey: 'AGENDAR_VISITA' },
    { id: 'retomar', rotuloKey: 'RETOMAR', se: aguardando },
    { id: 'lembrar', rotuloKey: lead.lembrete ? 'MUDAR_LEMBRETE' : 'LEMBRAR' },
    { id: 'adiar', rotuloKey: 'ADIAR', se: podeParar },
    { id: 'aguardar', rotuloKey: 'AGUARDAR_LANCAMENTO', se: podeParar },
    { id: 'ia', rotuloKey: 'PASSAR_IA' },
    { id: 'discard', rotuloKey: 'DESCARTAR', perigo: true },
  ];
  return acoes
    .filter(({ se = true }) => se)
    .map(({ se: _, rotuloKey, ...acao }) => ({
      ...acao,
      rotuloKey: `ARQOS_LEADS.ACAO.${rotuloKey}`,
    }));
};
