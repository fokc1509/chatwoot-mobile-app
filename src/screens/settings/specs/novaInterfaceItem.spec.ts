import en from '@/i18n/en.json';
import ptBR from '@/i18n/pt_BR.json';

import { novaInterfaceItem } from '../novaInterfaceItem';

jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('@/svg-icons', () => ({ GridIcon: 'GridIcon' }));

it('does not exist without access, whatever the preference', () => {
  expect(novaInterfaceItem({ podeUsar: false, on: false })).toBeNull();
  expect(novaInterfaceItem({ podeUsar: false, on: true })).toBeNull();
});

it.each([true, false])('is a switch that shows on = %s', on => {
  expect(novaInterfaceItem({ podeUsar: true, on })).toMatchObject({
    title: 'ARQOS_LEADS.MENU.NOVA_INTERFACE',
    checked: on,
  });
});

it('has the same title as on the web', () => {
  expect(ptBR.ARQOS_LEADS.MENU.NOVA_INTERFACE).toBe('Nova interface');
  expect(en.ARQOS_LEADS.MENU.NOVA_INTERFACE).toBe('New interface');
});
