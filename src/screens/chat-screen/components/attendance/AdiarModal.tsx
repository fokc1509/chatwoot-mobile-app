import React, { useEffect, useState } from 'react';
import { Keyboard, Pressable, Text, TextInput, View } from 'react-native';

import I18n from '@/i18n';
import { useTailwind } from '@/theme/useTailwind';
import { adiarValid, linhasDaRegra, type ActiveFlow } from './attendanceFlowViewModel';
import { AttendanceModalShell } from './ConfirmModal';
import { OptionField } from './OptionField';
import { VISITA_EMPREENDIMENTOS } from './visitaViewModel';

const EMPREENDIMENTO_OPTIONS = VISITA_EMPREENDIMENTOS.map(value => ({ value, label: value }));

interface AdiarModalProps
  extends Pick<ActiveFlow, 'nova' | 'regra' | 'recusa' | 'sugestao' | 'rascunho'> {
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
  /** `empreendimento`: aguardar in the new interface only. */
  onSubmit: (motivo: string, empreendimento?: string) => void;
  /** Both ways out give the text, which a refused request keeps. */
  onCancel: (motivo: string) => void;
  /** "É para marcar visita?" shortcut (adiar only). */
  onAgendarVisita?: (motivo: string) => void;
  /** iOS only: the modal has finished closing. */
  onDismiss?: () => void;
}

/**
 * Adiar 15 dias (`vigia_adiar`) and Aguardando lançamento (`aguardar_lancamento`):
 * motivo of at least `minimo` characters. In the new interface they also show what the server
 * said of the action, and aguardar asks for the empreendimento.
 */
export const AdiarModal = ({
  scope = 'ADIAR_MODAL',
  visible,
  submitting,
  minimo,
  posVisita = false,
  nova,
  regra,
  recusa,
  sugestao,
  rascunho = '',
  error,
  onClearError,
  onSubmit,
  onCancel,
  onAgendarVisita,
  onDismiss,
}: AdiarModalProps) => {
  const tailwind = useTailwind();
  const [motivo, setMotivo] = useState('');
  const [escolhido, setEscolhido] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setMotivo(rascunho);
    setEscolhido(null);
    // Only on opening: the text is the agent's from there on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // The sentence must be read, and the keyboard may be over it.
  useEffect(() => {
    if (recusa) Keyboard.dismiss();
  }, [recusa]);

  const handleChange = (value: string) => {
    setMotivo(value);
    if (error) onClearError();
  };

  const manter = nova && scope === 'ADIAR_MODAL';
  const pedeEmpreendimento = nova && scope === 'AGUARDAR_MODAL';
  const empreendimento = pedeEmpreendimento ? (escolhido ?? sugestao ?? '') : undefined;
  const handleEmpreendimento = (value: string) => {
    setEscolhido(value);
    if (error) onClearError();
  };

  // Keeping the lead was refused as a whole: another text does not change the answer.
  const travado = !!manter && !!recusa;
  const valid = adiarValid(motivo, minimo) && empreendimento !== '' && !travado;
  const textScope = manter ? 'MANTER_MODAL' : scope;
  const refusal = (style: string) => (
    <Text accessibilityRole="alert" style={tailwind.style('text-sm text-ruby-900', style)}>
      {recusa}
    </Text>
  );

  return (
    <AttendanceModalShell
      visible={visible}
      title={I18n.t(`ATTENDANCE.${textScope}.TITLE`)}
      submitting={submitting}
      cancelLabel={I18n.t(`ATTENDANCE.${scope}.CANCEL`)}
      confirmLabel={I18n.t(`ATTENDANCE.${textScope}.CONFIRM`)}
      confirmDisabled={!valid}
      onConfirm={() => onSubmit(motivo, empreendimento)}
      onCancel={() => onCancel(motivo)}
      onDismiss={onDismiss}
      scroll={nova}>
      {manter && recusa ? refusal('mb-3') : null}
      {manter && !recusa && regra ? (
        <View accessibilityLiveRegion="polite" style={tailwind.style('mb-3 gap-1')}>
          {linhasDaRegra(regra).map(linha => (
            <Text key={linha} style={tailwind.style('text-sm text-gray-950')}>
              {linha}
            </Text>
          ))}
        </View>
      ) : null}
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
            hitSlop={nova ? 14 : 8}
            onPress={() => onAgendarVisita(motivo)}>
            <Text style={tailwind.style('text-sm font-inter-medium-24 text-blue-800 underline')}>
              {I18n.t('ATTENDANCE.ADIAR_MODAL.AGENDAR_LINK')}
            </Text>
          </Pressable>
        </View>
      ) : null}
      {empreendimento !== undefined ? (
        <View style={tailwind.style('mb-3')}>
          <OptionField
            label={I18n.t('ATTENDANCE.AGUARDAR_MODAL.EMPREENDIMENTO')}
            placeholder={I18n.t('ATTENDANCE.AGUARDAR_MODAL.EMPREENDIMENTO_PLACEHOLDER')}
            value={empreendimento}
            valueLabel={empreendimento}
            options={EMPREENDIMENTO_OPTIONS}
            disabled={submitting}
            wrap
            onChange={handleEmpreendimento}
          />
        </View>
      ) : null}
      <Text style={tailwind.style('text-sm font-inter-medium-24 text-gray-950')}>
        {I18n.t(
          posVisita ? 'ATTENDANCE.ADIAR_MODAL.LABEL_FEEDBACK' : `ATTENDANCE.${textScope}.LABEL`,
        )}
      </Text>
      <TextInput
        value={motivo}
        onChangeText={handleChange}
        multiline
        autoFocus={!pedeEmpreendimento}
        editable={!submitting}
        textAlignVertical="top"
        placeholder={I18n.t(`ATTENDANCE.${scope}.PLACEHOLDER`)}
        placeholderTextColor={tailwind.color(nova ? 'text-gray-900' : 'text-gray-700')}
        keyboardAppearance={tailwind.isDark ? 'dark' : 'light'}
        style={tailwind.style(
          'mt-2 min-h-[88px] max-h-[160px] p-3 rounded-[12px] border border-blackA-A4 text-md text-gray-950',
        )}
      />
      <Text style={tailwind.style('mt-1 text-xs text-right text-gray-800')}>
        {I18n.t(`ATTENDANCE.${scope}.COUNTER`, { count: motivo.trim().length, minimo })}
      </Text>
      {error ? (
        <Text
          accessibilityRole="alert"
          style={tailwind.style('mt-2 text-sm', nova ? 'text-ruby-900' : 'text-ruby-800')}>
          {error}
        </Text>
      ) : null}
      {pedeEmpreendimento && recusa ? refusal('mt-2') : null}
    </AttendanceModalShell>
  );
};
