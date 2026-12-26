import { useTailwind } from '@/theme/useTailwind';
import React, { useState, useEffect, useRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet } from 'react-native';
import Animated from 'react-native-reanimated';

import { useRefsContext } from '@/context';
import { LabelTag } from '@/svg-icons';
import { Icon } from '@/components-next/common/icon';
import { SearchBar } from '@/components-next/common/search';
import { Sheet, type SheetRef } from '@/components-next/common/sheet/Sheet';
import { useAppSelector } from '@/hooks';
import { filterLabels } from '@/store/label/labelSelectors';

import { LabelItem } from '../LabelItem';
import { LabelStack } from './LabelStack';
import { IOS_DESIGN } from '@/utils';
import { useIsInDetailPane } from '@/navigation/split/SplitViewContext';

interface LabelActionsProps {
  labels: string[];
  /** Rejects when the labels were not saved, so the ticks go back. */
  onLabelsUpdate: (updatedLabels: string[]) => Promise<unknown>;
  sheetRef?: React.RefObject<SheetRef | null>;
  titleText?: string;
  addLabelText?: string;
  searchPlaceholderText?: string;
  /** The role may not change labels: shows them without the picker. */
  readOnly?: boolean;
  /** Selected labels the user may not take off. */
  lockedLabels?: string[];
}

export const LabelActions = (props: LabelActionsProps) => {
  const tailwind = useTailwind();
  const isInPane = useIsInDetailPane() || IOS_DESIGN;
  const {
    labels,
    onLabelsUpdate,
    sheetRef,
    titleText,
    addLabelText,
    searchPlaceholderText,
    readOnly = false,
    lockedLabels,
  } = props;
  const [searchTerm, setSearchTerm] = useState('');

  const [selectedLabels, setSelectedLabels] = useState(labels);

  // What the server is known to hold, and the last change sent to it.
  const savedLabelsRef = useRef(labels);
  const lastUpdateRef = useRef(0);

  useEffect(() => {
    savedLabelsRef.current = labels;
    setSelectedLabels(labels);
  }, [labels]);

  const { addLabelSheetRef: contextAddLabelSheetRef } = useRefsContext();
  const addLabelSheetRef = sheetRef || contextAddLabelSheetRef;

  const allLabels = useAppSelector(state => filterLabels(state, ''));

  const filteredLabels = useAppSelector(state => filterLabels(state, searchTerm));

  const selectedLabelItems =
    allLabels && selectedLabels
      ? allLabels.filter(({ title }) => {
          return selectedLabels?.includes(title);
        })
      : [];

  const handleAddLabelPress = () => {
    addLabelSheetRef.current?.present();
  };

  const handleOnSubmitEditing = () => {
    addLabelSheetRef.current?.dismiss();
  };

  const handleChangeText = (text: string) => {
    setSearchTerm(text);
  };

  const handleAddOrUpdateLabels = async (label: string) => {
    const updatedLabels = selectedLabels.includes(label)
      ? selectedLabels.filter(item => item !== label)
      : [...selectedLabels, label];
    const update = ++lastUpdateRef.current;
    setSelectedLabels(updatedLabels);
    try {
      await onLabelsUpdate(updatedLabels);
      savedLabelsRef.current = updatedLabels;
    } catch {
      // The API interceptor shows the reason. A newer change carries the whole list and decides.
      if (update === lastUpdateRef.current) setSelectedLabels(savedLabelsRef.current);
    }
  };

  if (readOnly && selectedLabelItems.length === 0) return null;

  return (
    <Animated.View>
      <Animated.View style={tailwind.style('pl-4')}>
        <Animated.Text
          style={tailwind.style(
            'text-sm font-inter-medium-24 leading-[16px] tracking-[0.32px] text-gray-700',
          )}>
          {titleText}
        </Animated.Text>
      </Animated.View>
      <Animated.View style={tailwind.style('flex flex-row flex-wrap pl-4')}>
        {selectedLabelItems.map((label, index) => (
          <LabelItem key={index} index={index} item={label} />
        ))}
        {readOnly ? null : (
          <Pressable
            onPress={handleAddLabelPress}
            style={({ pressed }) => [
              isInPane ? null : styles.labelShadow,
              tailwind.style(
                'flex flex-row items-center bg-white px-3 py-[7px] rounded-lg mr-2 mt-3',
                pressed ? 'bg-blue-100' : '',
              ),
            ]}>
            <Icon icon={<LabelTag />} size={16} />
            <Animated.Text
              style={tailwind.style(
                'text-md font-inter-medium-24 leading-[17px] tracking-[0.24px] pl-1.5 text-blue-800',
              )}>
              {addLabelText}
            </Animated.Text>
          </Pressable>
        )}
      </Animated.View>
      {readOnly ? null : (
        <Sheet ref={addLabelSheetRef} height={316} scrollable onDismiss={() => setSearchTerm('')}>
          <SearchBar
            onSubmitEditing={handleOnSubmitEditing}
            onChangeText={handleChangeText}
            placeholder={searchPlaceholderText}
            returnKeyLabel="done"
            returnKeyType="done"
          />
          <ScrollView showsVerticalScrollIndicator={false}>
            <LabelStack
              filteredLabels={filteredLabels}
              selectedLabels={selectedLabels}
              isStandAloneComponent={allLabels.length > 3}
              handleLabelPress={handleAddOrUpdateLabels}
              lockedLabels={lockedLabels}
            />
          </ScrollView>
        </Sheet>
      )}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  labelShadow:
    Platform.select({
      ios: {
        shadowColor: '#00000040',
        shadowOffset: { width: 0, height: 0.15 },
        shadowRadius: 2,
        shadowOpacity: 0.35,
        elevation: 2,
      },
      android: {
        elevation: 4,
        backgroundColor: 'white',
      },
    }) || {}, // Add fallback empty object
});
