import type { Inbox } from '@/types/Inbox';
import { bulkSelectableLabels, touchesCommercialInbox } from '../arqosLabels';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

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
    'aguardando-lancamento',
    'arqos',
  ])('leaves out %s', title => {
    expect(bulkSelectableLabels([label(title)], true)).toEqual([]);
  });

  it('keeps every other label, in order', () => {
    const labels = [label('vip'), label('descartado'), label('arqos-evento'), label('parceria')];
    expect(bulkSelectableLabels(labels, true).map(({ title }) => title)).toEqual([
      'vip',
      'arqos-evento',
      'parceria',
    ]);
  });

  it('keeps everything outside commercial inboxes', () => {
    const labels = [label('vip'), label('descartado'), label('arqos')];
    expect(bulkSelectableLabels(labels, false)).toEqual(labels);
  });
});

describe('touchesCommercialInbox', () => {
  const inboxes = [
    { id: 1, automacoesComerciais: { enabled: true, botoes: { enabled: false } } },
    { id: 2 },
  ] as unknown as Inbox[];

  it('is true when any of the inboxes is commercial', () => {
    expect(touchesCommercialInbox([1], inboxes)).toBe(true);
    expect(touchesCommercialInbox([2, 1], inboxes)).toBe(true);
  });

  it('is false when none is', () => {
    expect(touchesCommercialInbox([2], inboxes)).toBe(false);
    expect(touchesCommercialInbox([], inboxes)).toBe(false);
  });

  it('takes an inbox that is not loaded as commercial', () => {
    expect(touchesCommercialInbox([2, 9], inboxes)).toBe(true);
  });
});
