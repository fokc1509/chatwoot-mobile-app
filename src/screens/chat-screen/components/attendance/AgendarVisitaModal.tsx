import React, { useEffect, useLayoutEffect, useMemo, useReducer } from 'react';
import { Text, View } from 'react-native';

import I18n from '@/i18n';
import type { SheetOption } from '@/screens/meta-templates/components/OptionSheet';
import { useTailwind } from '@/theme/useTailwind';
import { AttendanceModalShell } from './ConfirmModal';
import { OptionField } from './OptionField';
import {
  EMPTY_VISITA_FORM,
  VISITA_EMPREENDIMENTOS,
  VISITA_HORARIOS,
  visitaCanConfirm,
  visitaDataLabel,
  visitaDatas,
  visitaDraftReducer,
  type VisitaFormState,
} from './visitaViewModel';

const toOption = (value: string): SheetOption => ({ value, label: value });
const HORARIO_OPTIONS = VISITA_HORARIOS.map(toOption);
const EMPREENDIMENTO_OPTIONS = VISITA_EMPREENDIMENTOS.map(toOption);

interface AgendarVisitaModalProps {
  visible: boolean;
  submitting: boolean;
  nova?: boolean;
  /** Server refusal shown inline; the modal stays open so the choices are kept. */
  error: string | null;
  /** Prefill; a new value after opening only replaces a form the agent has not touched. */
  initial: VisitaFormState;
  /** The prefill is being refreshed: the form is read-only and cannot be confirmed. */
  prefilling: boolean;
  onClearError: () => void;
  onSubmit: (form: VisitaFormState) => void;
  onCancel: () => void;
}

/** Agendar visita (`agendar_visita`): date, time and empreendimento, all required. */
export const AgendarVisitaModal = ({
  visible,
  submitting,
  nova,
  error,
  initial,
  prefilling,
  onClearError,
  onSubmit,
  onCancel,
}: AgendarVisitaModalProps) => {
  const tailwind = useTailwind();
  const [{ form }, dispatchDraft] = useReducer(visitaDraftReducer, {
    form: EMPTY_VISITA_FORM,
    touched: false,
  });

  // Order matters: a new `initial` seeds first, then an opening resets the draft.
  // Layout effect, so Confirm is never enabled over the form from before the seed.
  useLayoutEffect(() => {
    dispatchDraft({ type: 'seed', initial });
  }, [initial]);

  useEffect(() => {
    if (visible) dispatchDraft({ type: 'open', initial });
    // Only on opening: a later `initial` goes through the seed above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Recomputed on each opening, so the list never starts on a past day.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const dataOptions = useMemo(() => visitaDatas(new Date()), [visible]);

  const change = (field: keyof VisitaFormState) => (value: string) => {
    dispatchDraft({ type: 'change', field, value });
    if (error) onClearError();
  };

  const handleConfirm = () => {
    dispatchDraft({ type: 'submit' });
    onSubmit(form);
  };

  return (
    <AttendanceModalShell
      visible={visible}
      title={I18n.t('ATTENDANCE.AGENDAR_MODAL.TITLE')}
      submitting={submitting}
      cancelLabel={I18n.t('ATTENDANCE.AGENDAR_MODAL.CANCEL')}
      confirmLabel={I18n.t('ATTENDANCE.AGENDAR_MODAL.CONFIRM')}
      confirmDisabled={!visitaCanConfirm(form, prefilling)}
      onConfirm={handleConfirm}
      onCancel={onCancel}
      scroll={nova}
      error={nova ? error : null}>
      <Text style={tailwind.style('text-sm text-gray-800')}>
        {I18n.t('ATTENDANCE.AGENDAR_MODAL.DESC')}
      </Text>
      {/* Above the fields: the sheet is bottom-anchored, so they stay put when it goes. */}
      {prefilling ? (
        <Text accessibilityLiveRegion="polite" style={tailwind.style('mt-2 text-sm text-gray-700')}>
          {I18n.t('ATTENDANCE.AGENDAR_MODAL.UPDATING')}
        </Text>
      ) : null}
      <View style={tailwind.style('mt-3 gap-3')}>
        <OptionField
          label={I18n.t('ATTENDANCE.AGENDAR_MODAL.DATA')}
          placeholder={I18n.t('ATTENDANCE.AGENDAR_MODAL.DATA_PLACEHOLDER')}
          value={form.data}
          valueLabel={visitaDataLabel(form.data)}
          options={dataOptions}
          disabled={submitting || prefilling}
          onChange={change('data')}
        />
        <OptionField
          label={I18n.t('ATTENDANCE.AGENDAR_MODAL.HORA')}
          placeholder={I18n.t('ATTENDANCE.AGENDAR_MODAL.HORA_PLACEHOLDER')}
          value={form.hora}
          valueLabel={form.hora}
          options={HORARIO_OPTIONS}
          disabled={submitting || prefilling}
          onChange={change('hora')}
        />
        <OptionField
          label={I18n.t('ATTENDANCE.AGENDAR_MODAL.EMPREENDIMENTO')}
          placeholder={I18n.t('ATTENDANCE.AGENDAR_MODAL.EMPREENDIMENTO_PLACEHOLDER')}
          value={form.empreendimento}
          valueLabel={form.empreendimento}
          options={EMPREENDIMENTO_OPTIONS}
          disabled={submitting || prefilling}
          onChange={change('empreendimento')}
        />
      </View>
      {error && !nova ? (
        <Text accessibilityRole="alert" style={tailwind.style('mt-2 text-sm text-ruby-800')}>
          {error}
        </Text>
      ) : null}
    </AttendanceModalShell>
  );
};
