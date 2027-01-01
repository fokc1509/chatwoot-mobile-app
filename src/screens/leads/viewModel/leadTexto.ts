import i18n from '@/i18n';
import type { Lead, LeadVisita, Prazo } from '@/store/lead/leadTypes';
import { instantOf, spDaysBetween, spParts } from '@/utils/saoPaulo';

import { tomDaColuna, type Tone } from './leadTones';

// The texts of the web's `leadTexto.js` and `LeadCard.vue`, with the same names and rules.

type Instante = string | number;

const MINUTO_MS = 60000;
const DIA_POR_DISTANCIA: Record<number, string> = {
  [-1]: 'ARQOS_LEADS.DIA.ONTEM',
  0: 'ARQOS_LEADS.DIA.HOJE',
  1: 'ARQOS_LEADS.DIA.AMANHA',
};
const SEMANA = ['DOMINGO', 'SEGUNDA', 'TERCA', 'QUARTA', 'QUINTA', 'SEXTA', 'SABADO'];

const doisDigitos = (numero: number) => String(numero).padStart(2, '0');

/** A date the server left out or that cannot be read counts as absent in every text below. */
const temData = (em: Instante | null | undefined): em is Instante => !Number.isNaN(instantOf(em));

/** The text of a server code; empty when there is none or this version does not know it. */
const textoDoCodigo = (grupo: string, codigo: string | null | undefined): string =>
  codigo ? i18n.t(`ARQOS_LEADS.${grupo}.${codigo.toUpperCase()}`, { defaultValue: '' }) : '';

/** Distance to `em` in either direction: "20 min", "2 h", "3 dias". */
export const tempoAte = (em: Instante, agora: number, arredondar = Math.round): string => {
  if (!temData(em)) return '';

  const minutos = Math.max(1, arredondar(Math.abs(instantOf(em) - agora) / MINUTO_MS));
  if (minutos < 60) return i18n.t('ARQOS_LEADS.TEMPO.MINUTOS', { n: minutos });

  const horas = arredondar(minutos / 60);
  if (horas < 24) return i18n.t('ARQOS_LEADS.TEMPO.HORAS', { n: horas });

  const dias = arredondar(minutos / 1440);
  return i18n.t('ARQOS_LEADS.TEMPO.DIAS', { n: dias, count: dias });
};

/** Time left until `em`, still ahead. Rounds down: the screen never promises time there is not. */
const tempoQueFalta = (em: Instante, agora: number): string =>
  instantOf(em) - agora < MINUTO_MS
    ? i18n.t('ARQOS_LEADS.TEMPO.MENOS_DE_UM_MINUTO')
    : tempoAte(em, agora, Math.floor);

/** A visit is only overdue on the next day: on its own day the lead may be there. */
export const visitaVenceu = (quando: Instante, agora: number): boolean =>
  spDaysBetween(quando, agora) < 0;

/** "30/12" */
export const diaDoAno = (em: Instante): string => {
  if (!temData(em)) return '';

  const { day, month } = spParts(em);
  return i18n.t('ARQOS_LEADS.DIA.DATA', { dia: doisDigitos(day), mes: doisDigitos(month) });
};

/** "14h", "9h05" */
export const horaDoDia = (em: Instante): string => {
  if (!temData(em)) return '';

  const { hour, minute } = spParts(em);
  return minute
    ? i18n.t('ARQOS_LEADS.DIA.HORA_MINUTO', { h: hour, m: doisDigitos(minute) })
    : i18n.t('ARQOS_LEADS.DIA.HORA', { h: hour });
};

const diaEHora = (em: Instante, agora: number): string => {
  const diaKey = DIA_POR_DISTANCIA[spDaysBetween(em, agora)];
  return `${diaKey ? i18n.t(diaKey) : diaDoAno(em)} ${horaDoDia(em)}`;
};

const diaDaSemana = (em: Instante): string =>
  i18n.t(`ARQOS_LEADS.DIA.SEMANA.${SEMANA[spParts(em).weekday]}`);

/** In a sheet: "quarta, 30/12, às 14h"; on the same day, "hoje, às 16h". */
export const quandoPorExtenso = (em: Instante, agora: number): string => {
  if (!temData(em)) return '';

  return spDaysBetween(em, agora) === 0
    ? i18n.t('ARQOS_LEADS.DIA.HOJE_AS', { hora: horaDoDia(em) })
    : i18n.t('ARQOS_LEADS.DIA.SEMANA_AS', {
        semana: diaDaSemana(em),
        data: diaDoAno(em),
        hora: horaDoDia(em),
      });
};

/** On the card: "quarta, 14h"; a week or more away, "13/01, 9h". */
const quandoCurto = (em: Instante, agora: number): string => {
  const distancia = spDaysBetween(em, agora);
  if (distancia === 0) return `${i18n.t('ARQOS_LEADS.DIA.HOJE')}, ${horaDoDia(em)}`;

  const dia = distancia > 0 && distancia < 7 ? diaDaSemana(em) : diaDoAno(em);
  return `${dia}, ${horaDoDia(em)}`;
};

/**
 * For a `prazo` already past, the server answers the current time, which may be up to a minute ahead
 * of the device; when it expired is not known. For an open `cobranca` the time is the real one.
 */
export const prazoVencido = (prazo: Prazo | null, agora: number): boolean => {
  if (!prazo) return false;

  const falta = instantOf(prazo.em) - agora;
  if (prazo.tipo === 'prazo') return falta < MINUTO_MS;
  return prazo.tipo === 'cobranca' && falta <= 0;
};

/** "Lembrar quinta, 9h · Falar até quarta, 14h". Once the date comes, only the deadline. */
export const linhaDoLembrete = (
  { lembrete }: Pick<Lead, 'lembrete'>,
  agora: number,
): string | null => {
  if (!lembrete) return null;

  const { quando, prazo } = lembrete;
  const partes: string[] = [];
  if (instantOf(quando) > agora) {
    partes.push(i18n.t('ARQOS_LEADS.CARTAO.LEMBRAR', { quando: quandoCurto(quando, agora) }));
  }
  if (prazo?.tipo === 'prazo' && temData(prazo.em)) {
    partes.push(
      prazoVencido(prazo, agora)
        ? i18n.t('ARQOS_LEADS.CARTAO.PRAZO_VENCIDO')
        : i18n.t('ARQOS_LEADS.CARTAO.FALAR_ATE', { quando: quandoCurto(prazo.em, agora) }),
    );
  }
  return partes.join(' · ') || null;
};

/** In the Ficha: until when to talk to the lead, or until when it is kept. The visit is already there. */
export const prazoDaFicha = (
  prazo: Prazo | null,
  agora: number,
): { texto: string; urgente: boolean } | null => {
  if (!prazo || !temData(prazo.em)) return null;

  if (prazo.tipo === 'mantido') {
    if (instantOf(prazo.em) <= agora) return null;
    const quando = diaDoAno(prazo.em);
    return { texto: i18n.t('ARQOS_LEADS.LEMBRAR.QUADRO.MANTIDO', { quando }), urgente: false };
  }

  const vencido = prazoVencido(prazo, agora);
  if (prazo.tipo === 'cobranca') {
    const quando = quandoCurto(prazo.em, agora);
    return {
      texto: vencido
        ? i18n.t('ARQOS_LEADS.FICHA.PRAZO.COBRANCA_VENCIDA', { quando })
        : i18n.t('ARQOS_LEADS.FICHA.PRAZO.COBRANCA', { quando }),
      urgente: true,
    };
  }
  if (prazo.tipo === 'prazo') {
    return vencido
      ? { texto: i18n.t('ARQOS_LEADS.FICHA.PRAZO.VENCIDO'), urgente: true }
      : {
          texto: i18n.t('ARQOS_LEADS.FICHA.PRAZO.ATE', { quando: quandoCurto(prazo.em, agora) }),
          urgente: false,
        };
  }
  return null;
};

/** Empty for a stage this version does not know. */
export const nomeDaEtapa = (etapa: string): string => textoDoCodigo('ETAPA', etapa);

/** In negotiation the group already says so: the label shows the situation in the CRM. */
const textoDaEtapa = ({ etapa, negociacao }: Lead): string =>
  (etapa === 'proposta' && textoDoCodigo('ETAPA', negociacao)) || nomeDaEtapa(etapa);

const estadoDaVisita = ({ quando }: LeadVisita, agora: number): string => {
  if (instantOf(quando) > agora || visitaVenceu(quando, agora)) {
    return i18n.t('ARQOS_LEADS.ESTADO.VISITA', { quando: diaEHora(quando, agora) });
  }
  const { hour, minute } = spParts(quando);
  return i18n.t('ARQOS_LEADS.ESTADO.VISITA_HOJE', {
    hora: `${doisDigitos(hour)}:${doisDigitos(minute)}`,
  });
};

/** An overdue one may be waiting its turn: the server brings back a few a day for each broker. */
export const voltaDoLancamento = (
  { parado_em, lancamento_ate }: Pick<Lead, 'parado_em' | 'lancamento_ate'>,
  agora: number,
): string | null => {
  if (parado_em !== 'aguardando_lancamento' || !temData(lancamento_ate)) return null;

  return instantOf(lancamento_ate) <= agora
    ? i18n.t('ARQOS_LEADS.ESTADO.VOLTA_VENCIDA')
    : i18n.t('ARQOS_LEADS.ESTADO.VOLTA_EM', { data: diaDoAno(lancamento_ate) });
};

const estadoParado = (lead: Lead, agora: number): string => {
  const { subgrupo, adiado_ate } = lead;
  const volta = subgrupo === 'aguardando_lancamento' ? voltaDoLancamento(lead, agora) : null;
  if (volta) return volta;
  if (subgrupo !== 'adiados') return textoDoCodigo('SUBGRUPO', subgrupo);
  if (!temData(adiado_ate)) return i18n.t('ARQOS_LEADS.ESTADO.SEM_VOLTA');
  if (instantOf(adiado_ate) <= agora) return i18n.t('ARQOS_LEADS.ESTADO.VOLTA_VENCIDA');
  return i18n.t('ARQOS_LEADS.ESTADO.VOLTA', { tempo: tempoAte(adiado_ate, agora) });
};

/** How the lead is, in one line. Empty when the server sends only codes this version does not know. */
export const linhaDeEstado = (lead: Lead, agora: number): string => {
  const { coluna, motivo } = lead;
  const visita = temData(lead.visita?.quando) ? lead.visita : null;
  if (coluna === 'parados') return estadoParado(lead, agora);

  if (coluna === 'com_ia') {
    return temData(lead.com_ia_desde)
      ? i18n.t('ARQOS_LEADS.ESTADO.COM_IA', { tempo: tempoAte(lead.com_ia_desde, agora) })
      : i18n.t('ARQOS_LEADS.COLUNA.COM_IA');
  }

  if (lead.visita_atrasada && visita) {
    return i18n.t('ARQOS_LEADS.ESTADO.VISITA_ATRASADA', { tempo: tempoAte(visita.quando, agora) });
  }

  if (motivo === 'retomar_contato') {
    return temData(lead.retomar?.desde)
      ? i18n.t('ARQOS_LEADS.ESTADO.SEM_RESPOSTA', { tempo: tempoAte(lead.retomar.desde, agora) })
      : i18n.t('ARQOS_LEADS.MOTIVO.RETOMAR_CONTATO');
  }

  // A lead that has not written yet is not waiting for a reply: `espera_desde` is its arrival.
  if (motivo === 'primeiro_contato') {
    return temData(lead.espera_desde)
      ? i18n.t('ARQOS_LEADS.ESTADO.AGUARDA_CONTATO', { tempo: tempoAte(lead.espera_desde, agora) })
      : i18n.t('ARQOS_LEADS.MOTIVO.PRIMEIRO_CONTATO');
  }

  if (motivo === 'visita_sem_data') return i18n.t('ARQOS_LEADS.MOTIVO.VISITA_SEM_DATA');

  if (coluna === 'precisam' && lead.supervisao_respondeu) {
    return i18n.t('ARQOS_LEADS.ESTADO.SUPERVISAO_RESPONDEU');
  }
  if (coluna === 'precisam' && lead.espera_resposta && temData(lead.espera_desde)) {
    return i18n.t('ARQOS_LEADS.ESTADO.ESPERA', { tempo: tempoAte(lead.espera_desde, agora) });
  }
  if ((coluna === 'precisam' || coluna === 'visita') && visita) {
    return estadoDaVisita(visita, agora);
  }
  return textoDaEtapa(lead);
};

/** When the lead is taken from the broker, whatever the reason. */
export const prazoDeDevolucao = (
  { retomar }: Pick<Lead, 'retomar'>,
  agora: number,
): string | null => {
  if (!retomar?.destino || !temData(retomar.devolve_em)) return null;

  const destino = `ARQOS_LEADS.PRAZO.${retomar.destino.toUpperCase()}`;
  const texto =
    instantOf(retomar.devolve_em) <= agora
      ? i18n.t(`${destino}_VENCIDO`, { defaultValue: '' })
      : i18n.t(destino, { tempo: tempoQueFalta(retomar.devolve_em, agora), defaultValue: '' });
  return texto || null;
};

/** The 24-hour reply window. */
export const textoDaJanela = (
  { aberta, fechaEm }: { aberta: boolean; fechaEm: number | null },
  agora: number,
): string => {
  if (!aberta) return i18n.t('ARQOS_LEADS.JANELA.FECHADA');
  if (!temData(fechaEm)) return i18n.t('ARQOS_LEADS.JANELA.ABERTA');
  return i18n.t('ARQOS_LEADS.JANELA.ABERTA_ATE', { tempo: tempoQueFalta(fechaEm, agora) });
};

export const oQueFazer = ({ motivo }: Pick<Lead, 'motivo'>): string | null =>
  textoDoCodigo('MOTIVO', motivo) || null;

/** In Vendidos the server reads the attribute as text, so a list arrives as its JSON. */
const listaDoJson = (texto: string): unknown[] | null => {
  if (!texto.startsWith('[')) return null;
  try {
    const lista: unknown = JSON.parse(texto);
    return Array.isArray(lista) ? lista : null;
  } catch {
    return null;
  }
};

/** The contact attribute may be a text or a list. Serves a `Lead` and a `Vendido`. */
export const empreendimentoDe = ({ empreendimento }: Pick<Lead, 'empreendimento'>): string => {
  const lista = typeof empreendimento === 'string' ? listaDoJson(empreendimento) : null;
  return [lista ?? empreendimento].flat().filter(Boolean).join(', ');
};

export interface CartaoDoLead {
  nome: string;
  fala: string | null;
  empreendimento: string;
  prazo: string | null;
  estado: string;
  tom: Tone;
  acao: string | null;
  semConfirmacao: string | null;
  visitaVencida: string | null;
  anotacao: string | null;
  lembrete: string | null;
  selo: string | null;
  /** What the screen reader says. */
  rotulo: string;
}

export const cartaoDoLead = (lead: Lead, agora: number): CartaoDoLead => {
  const nome = lead.nome ?? '';
  const prazo = prazoDeDevolucao(lead, agora);
  const estado = linhaDeEstado(lead, agora);
  const aFazer = oQueFazer(lead);
  // With no time to count, the state is already the action itself: do not repeat it.
  const acao = aFazer === estado ? null : aFazer;
  const semConfirmacao =
    lead.coluna === 'visita' && lead.visita_sem_confirmacao
      ? i18n.t('ARQOS_LEADS.CARTAO.SEM_CONFIRMACAO')
      : null;
  // With the overdue visit as the reason, the action already says it.
  const visitaVencida =
    lead.visita_vencida && lead.motivo !== 'visita_passou'
      ? i18n.t('ARQOS_LEADS.MOTIVO.VISITA_PASSOU')
      : null;
  const anotacao = (lead.motivo === 'lembrete' && lead.lembrete?.nota) || null;
  const lembrete = linhaDoLembrete(lead, agora);
  const selo = lead.pedido_pendente ? i18n.t('ARQOS_LEADS.CARTAO.PEDIDO_PENDENTE') : null;

  return {
    nome,
    fala: lead.ultima_fala?.texto || null,
    empreendimento: empreendimentoDe(lead),
    prazo,
    estado,
    tom: lead.visita_atrasada ? 'vermelho' : tomDaColuna(lead.coluna),
    acao,
    semConfirmacao,
    visitaVencida,
    anotacao,
    lembrete,
    selo,
    rotulo: [nome, prazo, estado, semConfirmacao, visitaVencida, acao, anotacao, lembrete, selo]
      .filter(Boolean)
      .join(', '),
  };
};
