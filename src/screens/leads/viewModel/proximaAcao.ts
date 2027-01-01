import type { Lead } from '@/store/lead/leadTypes';

/**
 * The next action on the lead screen. Following up, also by the reminder, is writing to the lead (no
 * flow). The visit ones open the same flow: on the server, a broker who schedules already confirms.
 */
export const proximaAcao = (
  { motivo, visita }: Pick<Lead, 'motivo' | 'visita'>,
  agora: number,
): { rotuloKey: string; flow: 'agendar' | null } => {
  if (motivo === 'retomar_contato' || motivo === 'lembrete') {
    return { rotuloKey: 'ARQOS_LEADS.MOTIVO.RETOMAR_CONTATO', flow: null };
  }
  if (!visita || visita.status === 'realizada') {
    return { rotuloKey: 'ARQOS_LEADS.ACAO.AGENDAR_VISITA', flow: 'agendar' };
  }
  const aConfirmar = visita.pre_reserva && Date.parse(visita.quando) > agora;
  return {
    rotuloKey: aConfirmar
      ? 'ARQOS_LEADS.ACAO.CONFIRMAR_VISITA'
      : 'ARQOS_LEADS.ACAO.REMARCAR_VISITA',
    flow: 'agendar',
  };
};
