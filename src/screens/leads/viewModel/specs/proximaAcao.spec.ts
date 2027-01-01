import i18n from '@/i18n';
import type { Lead } from '@/store/lead/leadTypes';

import { proximaAcao } from '../proximaAcao';

const AGORA = Date.parse('2026-12-26T15:00:00Z');
const FUTURA = '2026-12-27T13:00:00Z';
const PASSADA = '2026-12-26T14:00:00Z';

const acao = (lead: Partial<Lead>, agora = AGORA) => {
  const { rotuloKey, flow } = proximaAcao(lead as Lead, agora);
  return [i18n.t(rotuloKey), flow];
};

describe('proximaAcao', () => {
  it.each([
    ['sem visita', null, 'Agendar visita'],
    ['pré-reserva futura', { quando: FUTURA, status: null, pre_reserva: true }, 'Confirmar visita'],
    [
      'pré-reserva vencida',
      { quando: PASSADA, status: null, pre_reserva: true },
      'Remarcar visita',
    ],
    [
      'visita agendada',
      { quando: FUTURA, status: 'agendada', pre_reserva: false },
      'Remarcar visita',
    ],
    [
      'visita realizada',
      { quando: PASSADA, status: 'realizada', pre_reserva: false },
      'Agendar visita',
    ],
  ])('%s: %s', (_, visita, rotulo) => {
    expect(acao({ motivo: null, visita })).toEqual([rotulo, 'agendar']);
  });

  it('segue o relógio recebido, e não o do aparelho', () => {
    const visita = { quando: FUTURA, status: null, pre_reserva: true };
    expect(acao({ motivo: null, visita }, Date.parse(FUTURA))[0]).toBe('Remarcar visita');
  });

  it.each(['retomar_contato', 'lembrete'])('%s é escrever ao lead, sem fluxo a abrir', motivo => {
    expect(acao({ motivo, visita: null })).toEqual(['Retomar contato', null]);
  });

  it('motivo desconhecido segue a visita', () => {
    expect(acao({ motivo: 'motivo_novo', visita: null })).toEqual(['Agendar visita', 'agendar']);
  });
});
