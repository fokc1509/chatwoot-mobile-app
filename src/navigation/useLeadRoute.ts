import { useEffect, useState } from 'react';

import { useAppSelector } from '@/hooks';
import { interfaceKey, selectNovaInterface } from '@/store/arqos-interface/arqosInterfaceSelectors';
import { selectCurrentUserAccountId } from '@/store/auth/authSelectors';
import { leadReload } from '@/store/lead/leadReload';
import {
  selectLeadByDisplayId,
  selectLeadsAccountId,
  selectLeadsGeradoEm,
  selectLeadsStatus,
} from '@/store/lead/leadSelectors';

/** The longest wait for the list. A conversation opened by a push must not hang on a slow network. */
const ESPERA_MS = 4000;

export type LeadRoute = 'conferindo' | 'lead' | 'conversa' | 'saiu';

/** What the list says of a conversation. A list of another account says nothing. */
type Busca = 'sem_lista' | 'erro' | 'achou' | 'nao_esta';

interface Decisao {
  chave: string;
  situacao: LeadRoute;
  /** There was already a list, or an old error: only a reload asked for now may say it is no lead. */
  recarrega: boolean;
  /** That reload ended, or the wait did. */
  encerrada: boolean;
}

const decidir = (decisao: Decisao, nova: boolean, busca: Busca): LeadRoute => {
  const { situacao, recarrega, encerrada } = decisao;
  if (!nova || situacao === 'conversa') return 'conversa';
  // While the list is missing or failed, whether the lead left is not known.
  if (situacao === 'lead') return busca === 'nao_esta' ? 'saiu' : 'lead';
  if (situacao === 'saiu') return 'saiu';

  if (encerrada && busca !== 'achou') return 'conversa';
  if (busca === 'achou') return 'lead';
  return recarrega || busca === 'sem_lista' ? 'conferindo' : 'conversa';
};

/**
 * Where a conversation opens: on the lead screen when it is one of the broker's leads, else on the
 * chat. Decided once per conversation, user and account; from then on a lead may only leave.
 */
export const useLeadRoute = (conversationId: number): LeadRoute => {
  const nova = useAppSelector(selectNovaInterface);
  const dono = useAppSelector(interfaceKey);
  const busca = useAppSelector((state): Busca => {
    if (selectLeadsAccountId(state) !== selectCurrentUserAccountId(state)) return 'sem_lista';
    if (selectLeadByDisplayId(state, conversationId)) return 'achou';
    if (selectLeadsStatus(state) === 'erro') return 'erro';
    return selectLeadsGeradoEm(state) === null ? 'sem_lista' : 'nao_esta';
  });

  const chave = `${dono}|${conversationId}`;
  const comeco = (): Decisao => ({
    chave,
    situacao: 'conferindo',
    recarrega: busca !== 'sem_lista',
    encerrada: false,
  });
  const [guardada, setGuardada] = useState(comeco);
  const anterior = guardada.chave === chave ? guardada : comeco();
  const situacao = decidir(anterior, nova, busca);
  const { recarrega } = anterior;
  // Kept during the render, so that the answer for the previous conversation is never drawn.
  if (anterior !== guardada || situacao !== anterior.situacao) {
    setGuardada({ ...anterior, situacao });
  }

  const conferindo = situacao === 'conferindo';
  useEffect(() => {
    if (!conferindo) return;
    let valendo = true;
    const encerrar = () => {
      if (valendo) setGuardada(atual => ({ ...atual, encerrada: true }));
    };
    const espera = setTimeout(encerrar, ESPERA_MS);
    if (recarrega) leadReload.reloadNow().then(encerrar);
    return () => {
      valendo = false;
      clearTimeout(espera);
    };
  }, [chave, conferindo, recarrega]);

  return situacao;
};
