import React, { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import I18n from '@/i18n';
import { useTailwind } from '@/theme/useTailwind';
import { adiarValid } from './attendanceFlowViewModel';
import { AttendanceModalShell } from './ConfirmModal';

interface AdiarModalProps {
  /** Copy block: Adiar 15 dias, or Aguardando lançamento (same form, same minimum). */
  scope?: 'ADIAR_MODAL' | 'AGUARDAR_MODAL';
  visible: boolean;
  submitting: boolean;
  /** Minimum length of the motivo (larger once the server refused a shorter one). */
  minimo: number;
  /** The motivo is also the feedback of the visit (adiar only). */
  posVisita?: boolean;
  /** Server error shown inline; the modal stays open so the text is kept. */
  error: string | null;
  onClearError: () => void;
  onSubmit: (motivo: string) => void;
  onCancel: () => void;
  /** "É para marcar visita?" shortcut (adiar only). */
  onAgendarVisita?: () => void;
  /** iOS only: the modal has finished closing. */
  onDismiss?: () => void;
}

/**
 * Adiar 15 dias (`vigia_adiar`) and Aguardando lançamento (`aguardar_lancamento`):
 * motivo of at least `minimo` characters.
 */
export const AdiarModal = ({
  scope = 'ADIAR_MODAL',
  visible,
  submitting,
  minimo,
  posVisita = false,
  error,
  onClearError,
  onSubmit,
  onCancel,
  onAgendarVisita,
  onDismiss,
}: AdiarModalProps) => {
  const tailwind = useTailwind();
  const [motivo, setMotivo] = useState('');

  useEffect(() => {
    if (visible) setMotivo('');
  }, [visible]);

  const handleChange = (value: string) => {
    setMotivo(value);
    if (error) onClearError();
  };

  const valid = adiarValid(motivo, minimo);

  return (
    <AttendanceModalShell
      visible={visible}
      title={I18n.t(`ATTENDANCE.${scope}.TITLE`)}
      submitting={submitting}
      cancelLabel={I18n.t(`ATTENDANCE.${scope}.CANCEL`)}
      confirmLabel={I18n.t(`ATTENDANCE.${scope}.CONFIRM`)}
      confirmDisabled={!valid}
      onConfirm={() => onSubmit(motivo)}
      onCancel={onCancel}
      onDismiss={onDismiss}>
      {scope === 'AGUARDAR_MODAL' ? (
        <Text style={tailwind.style('mb-3 text-sm text-gray-800')}>
          {I18n.t('ATTENDANCE.AGUARDAR_MODAL.HELP')}
        </Text>
      ) : null}
      {scope === 'ADIAR_MODAL' && onAgendarVisita ? (
        <View style={tailwind.style('mb-3 flex-row flex-wrap items-center gap-1')}>
          <Text style={tailwind.style('text-sm text-gray-800')}>
            {I18n.t('ATTENDANCE.ADIAR_MODAL.AGENDAR_HINT')}
          </Text>
          <Pressable
            accessibilityRole="link"
            accessibilityState={{ disabled: submitting }}
            disabled={submitting}
            hitSlop={8}
            onPress={onAgendarVisita}>
            <Text style={tailwind.style('text-sm font-inter-medium-24 text-blue-800 underline')}>
              {I18n.t('ATTENDANCE.ADIAR_MODAL.AGENDAR_LINK')}
            </Text>
          </Pressable>
        </View>
      ) : null}
      <Text style={tailwind.style('text-sm font-inter-medium-24 text-gray-950')}>
        {I18n.t(posVisita ? 'ATTENDANCE.ADIAR_MODAL.LABEL_FEEDBACK' : `ATTENDANCE.${scope}.LABEL`)}
      </Text>
      <TextInput
        value={motivo}
        onChangeText={handleChange}
        multiline
        autoFocus
        editable={!submitting}
        textAlignVertical="top"
        placeholder={I18n.t(`ATTENDANCE.${scope}.PLACEHOLDER`)}
        placeholderTextColor={tailwind.color('text-gray-700')}
        keyboardAppearance={tailwind.isDark ? 'dark' : 'light'}
        style={tailwind.style(
          'mt-2 min-h-[88px] max-h-[160px] p-3 rounded-[12px] border border-blackA-A4 text-md text-gray-950',
        )}
      />
      <Text style={tailwind.style('mt-1 text-xs text-right text-gray-800')}>
        {I18n.t(`ATTENDANCE.${scope}.COUNTER`, { count: motivo.trim().length, minimo })}
      </Text>
      {error ? (
        <Text accessibilityRole="alert" style={tailwind.style('mt-2 text-sm text-ruby-800')}>
          {error}
        </Text>
      ) : null}
    </AttendanceModalShell>
  );
};
