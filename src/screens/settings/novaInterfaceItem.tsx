import i18n from '@/i18n';
import { GridIcon } from '@/svg-icons';
import type { GenericListType } from '@/types';

/** The "Nova interface" switch of the preferences list; null for who may not use it. */
export const novaInterfaceItem = ({
  podeUsar,
  on,
}: {
  podeUsar: boolean;
  on: boolean;
}): GenericListType | null =>
  podeUsar
    ? { title: i18n.t('ARQOS_LEADS.MENU.NOVA_INTERFACE'), icon: <GridIcon />, checked: on }
    : null;
