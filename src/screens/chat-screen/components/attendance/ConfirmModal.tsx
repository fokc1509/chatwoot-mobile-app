import React, { useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import I18n from '@/i18n';
import { useTailwind } from '@/theme/useTailwind';
import { LigacaoButton } from '@/screens/ligacoes/components/LigacaoButton';

interface AttendanceModalShellProps {
  visible: boolean;
  title: string;
  /** Close request (backdrop / Android back); ignored while submitting. */
  onCancel: () => void;
  submitting: boolean;
  /** Hidden when absent (discard step 1 has no confirm, like the web). */
  confirmLabel?: string;
  confirmDisabled?: boolean;
  onConfirm?: () => void;
  cancelLabel?: string;
  /** The sheet has finished appearing. */
  onShow?: () => void;
  /** iOS only: the sheet has finished closing (another one can be presented). */
  onDismiss?: () => void;
  /** The content scrolls when it does not fit, such as with the keyboard open. */
  scroll?: boolean;
  /** Sentence said just above the buttons, always in sight. */
  error?: string | null;
  children?: React.ReactNode;
}

/** Bottom sheet shared by the attendance modals (same look as the app's option sheets). */
export const AttendanceModalShell = ({
  visible,
  title,
  onCancel,
  submitting,
  confirmLabel,
  confirmDisabled = false,
  onConfirm,
  cancelLabel = I18n.t('ATTENDANCE.DISCARD_MODAL.CANCEL'),
  onShow,
  onDismiss,
  scroll = false,
  error,
  children,
}: AttendanceModalShellProps) => {
  const tailwind = useTailwind();
  const scrollRef = useRef<ScrollView>(null);
  // The text being typed is at the end.
  useEffect(() => {
    if (!scroll || !visible) return undefined;
    const subscription = Keyboard.addListener('keyboardDidShow', () =>
      scrollRef.current?.scrollToEnd({ animated: true }),
    );
    return () => subscription.remove();
  }, [scroll, visible]);
  // On Android the live region below says it; iOS has none, nor a trait for the `alert` role.
  useEffect(() => {
    if (Platform.OS === 'ios' && visible && error) {
      AccessibilityInfo.announceForAccessibility(error);
    }
  }, [visible, error]);
  const requestClose = () => {
    if (!submitting) onCancel();
  };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={requestClose}
      onShow={onShow}
      onDismiss={onDismiss}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={tailwind.style('flex-1 bg-blackA-A9 justify-end')}>
        <Pressable
          style={tailwind.style('flex-1', scroll ? 'min-h-[48px]' : '')}
          onPress={requestClose}
          accessibilityRole="none"
        />
        <SafeAreaView
          edges={['bottom']}
          style={tailwind.style('bg-white rounded-t-2xl px-4 pt-4', scroll ? 'flex-shrink' : '')}>
          <Text style={tailwind.style('text-[17px] font-inter-580-24 text-gray-950')}>{title}</Text>
          {scroll ? (
            <ScrollView
              ref={scrollRef}
              keyboardShouldPersistTaps="handled"
              style={tailwind.style('mt-3 flex-grow-0 flex-shrink')}>
              {children}
            </ScrollView>
          ) : (
            <View style={tailwind.style('mt-3')}>{children}</View>
          )}
          {error ? (
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={tailwind.style('mt-3 text-sm text-ruby-900')}>
              {error}
            </Text>
          ) : null}
          <View style={tailwind.style('mt-4 mb-4 flex-row gap-2')}>
            <LigacaoButton grow text={cancelLabel} disabled={submitting} onPress={requestClose} />
            {confirmLabel ? (
              <LigacaoButton
                grow
                variant="primary"
                text={confirmLabel}
                disabled={confirmDisabled || submitting}
                onPress={onConfirm}
              />
            ) : null}
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
};

export type ConfirmScope =
  | 'IA_CONFIRM'
  | 'ENVIAR_MSG_CONFIRM'
  | 'RETOMAR_CONFIRM'
  | 'ENCERRAR_VISITA_CONFIRM';

interface ConfirmModalProps {
  visible: boolean;
  scope: ConfirmScope;
  submitting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Confirm-only flows: Mover p/ IA (`switch_to_ia`), Enviar mensagem, Retomar atendimento and
 * Voltar ao atendimento (`encerrar_visita`).
 */
export const ConfirmModal = ({
  visible,
  scope,
  submitting,
  onConfirm,
  onCancel,
}: ConfirmModalProps) => {
  const tailwind = useTailwind();
  return (
    <AttendanceModalShell
      visible={visible}
      title={I18n.t(`ATTENDANCE.${scope}.TITLE`)}
      submitting={submitting}
      confirmLabel={I18n.t(`ATTENDANCE.${scope}.CONFIRM`)}
      onConfirm={onConfirm}
      onCancel={onCancel}>
      <Text style={tailwind.style('text-sm text-gray-800')}>
        {I18n.t(`ATTENDANCE.${scope}.DESC`)}
      </Text>
    </AttendanceModalShell>
  );
};
