import { bulkSelectableLabels } from '../arqosLabels';

const label = (title: string) => ({ title });

describe('bulkSelectableLabels', () => {
  it.each([
    'cliente',
    'descartado',
    'reativacao',
    'optout',
    'invalido',
    'fup-ia',
    'inteligencia_arqos',
    'fup-corretor',
    'blackteam',
    'remaxsf',
    'arqos',
  ])('leaves out %s', title => {
    expect(bulkSelectableLabels([label(title)])).toEqual([]);
  });

  it('keeps every other label, in order', () => {
    const labels = [label('vip'), label('descartado'), label('arqos-evento'), label('parceria')];
    expect(bulkSelectableLabels(labels).map(({ title }) => title)).toEqual([
      'vip',
      'arqos-evento',
      'parceria',
    ]);
  });
});
