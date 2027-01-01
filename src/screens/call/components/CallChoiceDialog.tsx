import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components-next/button/Button';
import I18n from '@/i18n';
import { InfoIcon } from '@/svg-icons/list-icons/Info';
import { useTailwind } from '@/theme/useTailwind';
import type { CallChoice, CallChoiceBox } from '@/utils/callChoiceEvents';

const TEXTS = 'CONVERSATION.CALLS.ARQOS.ALTERNATE_';

type Content = {
  title: string;
  text: string;
  info?: string;
  // From top to bottom; the first is the main one.
  buttons: [CallChoice, string][];
};

const contentOf = (box: CallChoiceBox): Content => {
  switch (box.kind) {
    case 'permission':
      return {
        title: 'PERMISSION_TITLE',
        text: 'PERMISSION_TEXT',
        info: box.alternateProvider === 'meta' ? 'INFO_META' : 'INFO_WZZ',
        buttons: [
          ['ask', 'ASK_PERMISSION'],
          ['alternate', 'USE'],
          ['cancel', 'CANCEL'],
        ],
      };
    case 'meta_alternate':
      return {
        title: 'META_TITLE',
        text: 'META_TEXT',
        buttons: [
          ['continue', 'CONTINUE'],
          ['cancel', 'CANCEL'],
        ],
      };
    case 'line_failed':
      return {
        title: `${box.reason.toUpperCase()}_TITLE`,
        text: 'LINE_FAILED_TEXT',
        buttons: [
          ['alternate', 'USE'],
          ['cancel', 'CANCEL'],
        ],
      };
  }
};

type SheetProps = {
  box: CallChoiceBox;
  /** Whom the call is to, above the title. */
  lead?: string;
  /** The choice whose work is running: its button shows the progress, and none can be tapped. */
  busyChoice?: CallChoice;
  onChoose: (choice: CallChoice) => void;
};

const Sheet = ({ box, lead, busyChoice, onChoose }: SheetProps) => {
  const tailwind = useTailwind();
  const [isInfoOpen, setInfoOpen] = useState(false);
  const { title, text, info, buttons } = contentOf(box);
  const t = (key: string) => I18n.t(`${TEXTS}${key}`);
  return (
    <SafeAreaView
      edges={['bottom']}
      style={tailwind.style('bg-white rounded-t-2xl px-4 pt-4 max-h-[90%]')}>
      <ScrollView style={tailwind.style('grow-0 shrink')} bounces={false}>
        {lead ? (
          <Text
            numberOfLines={1}
            style={tailwind.style('mb-1 text-sm font-inter-medium-24 text-gray-700')}>
            {lead}
          </Text>
        ) : null}
        <View style={tailwind.style('flex-row items-start gap-2')}>
          <Text
            accessibilityRole="header"
            style={tailwind.style('flex-1 text-[17px] font-inter-580-24 text-gray-950')}>
            {t(title)}
          </Text>
          {info ? (
            <Pressable
              onPress={() => setInfoOpen(isOpen => !isOpen)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={t('INFO_LABEL')}
              accessibilityState={{ expanded: isInfoOpen }}
              style={tailwind.style('w-6 h-6')}>
              <InfoIcon />
            </Pressable>
          ) : null}
        </View>
        <Text style={tailwind.style('mt-3 text-sm text-gray-800')}>{t(text)}</Text>
        {info && isInfoOpen ? (
          <Text
            accessibilityLiveRegion="polite"
            style={tailwind.style('mt-3 p-3 rounded-xl bg-gray-100 text-sm text-gray-800')}>
            {t(info)}
          </Text>
        ) : null}
        <View style={tailwind.style('mt-4 mb-4 gap-2')}>
          {buttons.map(([choice, label], index) => (
            <Button
              key={choice}
              text={t(label)}
              variant={index === 0 ? 'primary' : 'secondary'}
              disabled={!!busyChoice}
              isLoading={choice === busyChoice}
              handlePress={() => onChoose(choice)}
            />
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

type CallChoiceDialogProps = SheetProps & {
  visible: boolean;
  onShow: () => void;
  /** iOS only: the sheet has finished closing. */
  onDismiss: () => void;
};

/** Bottom sheet in the look of `AttendanceModalShell`, with its buttons stacked. */
export const CallChoiceDialog = ({
  visible,
  box,
  lead,
  busyChoice,
  onChoose,
  onShow,
  onDismiss,
}: CallChoiceDialogProps) => {
  const tailwind = useTailwind();
  const cancel = () => {
    if (!busyChoice) onChoose('cancel');
  };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onShow={onShow}
      onRequestClose={cancel}
      onDismiss={onDismiss}>
      <View style={tailwind.style('flex-1 bg-blackA-A9 justify-end')}>
        <Pressable style={tailwind.style('flex-1')} onPress={cancel} accessibilityRole="none" />
        <Sheet box={box} lead={lead} busyChoice={busyChoice} onChoose={onChoose} />
      </View>
    </Modal>
  );
};
