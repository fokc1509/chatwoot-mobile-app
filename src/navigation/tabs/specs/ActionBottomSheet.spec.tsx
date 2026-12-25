import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import ActionBottomSheet from '../ActionBottomSheet';
import { Sheet } from '@/components-next/common/sheet/Sheet';
import { UpdateStatus } from '@/screens/conversations/components/conversation-actions';

jest.mock('@/components-next/common/sheet/Sheet', () => ({ Sheet: 'Sheet' }));
jest.mock('@/context', () => ({
  useRefsContext: () => ({ actionsModalSheetRef: { current: null } }),
}));
jest.mock('@/hooks', () => ({
  useAppDispatch: () => jest.fn(),
  useAppSelector: () => 'Status',
}));
jest.mock('@/screens/conversations/components/conversation-actions', () => ({
  UpdateAssignee: 'UpdateAssignee',
  UpdateStatus: 'UpdateStatus',
  UpdateLabels: 'UpdateLabels',
  UpdateTeam: 'UpdateTeam',
  UpdatePriority: 'UpdatePriority',
}));

const render = () => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<ActionBottomSheet />);
  });
  const sheet = renderer.root.findByType(Sheet).props;
  const { runAfterDismiss } = renderer.root.findByType(UpdateStatus).props;
  return { sheet, runAfterDismiss: runAfterDismiss as (callback: () => void) => void };
};

describe('ActionBottomSheet', () => {
  it('runs the stored flow once, when the sheet is dismissed', () => {
    const { sheet, runAfterDismiss } = render();
    const openFlow = jest.fn();

    sheet.onWillPresent();
    runAfterDismiss(openFlow);
    expect(openFlow).not.toHaveBeenCalled();

    sheet.onDismiss();
    sheet.onDismiss();
    expect(openFlow).toHaveBeenCalledTimes(1);
  });

  it('drops a flow whose dismissal was never reported when the sheet is presented again', () => {
    const { sheet, runAfterDismiss } = render();
    const staleFlow = jest.fn();
    runAfterDismiss(staleFlow);

    sheet.onWillPresent();
    sheet.onDismiss();

    expect(staleFlow).not.toHaveBeenCalled();
  });
});
