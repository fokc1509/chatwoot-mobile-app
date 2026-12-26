import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

import { LabelCell } from '../LabelCell';
import { LabelActions } from '../label-actions/LabelActions';

jest.mock('react-native', () =>
  Object.create(jest.requireActual('react-native'), {
    Pressable: { value: 'Pressable' },
    ScrollView: { value: 'ScrollView' },
  }),
);
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View', Text: 'Text' },
}));
jest.mock('@/theme/useTailwind', () => ({ useTailwind: () => ({ style: () => ({}) }) }));
jest.mock('@/context', () => ({ useRefsContext: () => ({ addLabelSheetRef: { current: null } }) }));
jest.mock('@/svg-icons', () => ({ LabelTag: 'LabelTag', TickIcon: 'TickIcon' }));
jest.mock('@/components-next/common/icon', () => ({ Icon: 'Icon' }));
jest.mock('@/components-next/common/search', () => ({ SearchBar: 'SearchBar' }));
jest.mock('@/components-next/common/sheet/Sheet', () => ({ Sheet: 'Sheet' }));
jest.mock('@/hooks', () => ({ useAppSelector: (selector: () => unknown) => selector() }));
const mockLabels = ['vip', 'parceria', 'arqos'].map((title, id) => ({ id, title, color: '#000' }));
jest.mock('@/store/label/labelSelectors', () => ({ filterLabels: () => mockLabels }));
jest.mock('../LabelItem', () => ({ LabelItem: 'LabelItem' }));
jest.mock('@/utils', () => ({ IOS_DESIGN: true }));
jest.mock('@/navigation/split/SplitViewContext', () => ({ useIsInDetailPane: () => false }));

const deferred = () => {
  let resolve!: () => void;
  let reject!: () => void;
  const promise = new Promise<void>((onResolve, onReject) => {
    resolve = onResolve;
    reject = () => onReject(new Error('refused'));
  });
  return { promise, resolve, reject };
};

const render = (props: Partial<React.ComponentProps<typeof LabelActions>> = {}) => {
  const onLabelsUpdate = jest.fn();
  const labels = props.labels ?? ['vip'];
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <LabelActions onLabelsUpdate={onLabelsUpdate} {...props} labels={labels} />,
    );
  });
  const cells = () => renderer.root.findAllByType(LabelCell);
  const cell = (title: string) => cells().find(({ props: { value } }) => value.title === title)!;
  return {
    renderer,
    onLabelsUpdate,
    cell,
    ticked: () => cells().flatMap(({ props: p }) => (p.isActive ? [p.value.title] : [])),
    // The handler waits for the request, which a test may leave pending: do not return it.
    press: (title: string) =>
      act(async () => {
        cell(title).props.handleLabelPress(title);
      }),
  };
};

describe('LabelActions', () => {
  it('ticks at once and keeps the tick when the change is saved', async () => {
    const { onLabelsUpdate, press, ticked } = render();
    onLabelsUpdate.mockResolvedValue(undefined);
    await press('parceria');
    expect(onLabelsUpdate).toHaveBeenCalledWith(['vip', 'parceria']);
    expect(ticked()).toEqual(['vip', 'parceria']);
  });

  it('goes back to the previous labels when the change fails', async () => {
    const { onLabelsUpdate, press, ticked } = render();
    const request = deferred();
    onLabelsUpdate.mockReturnValue(request.promise);
    await press('parceria');
    expect(ticked()).toEqual(['vip', 'parceria']);
    await act(async () => request.reject());
    expect(ticked()).toEqual(['vip']);
  });

  it('goes back to the last saved labels when a second change fails too', async () => {
    const { onLabelsUpdate, press, ticked } = render();
    const [first, second] = [deferred(), deferred()];
    onLabelsUpdate.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await press('parceria');
    await press('arqos');
    await act(async () => first.reject());
    expect(ticked()).toEqual(['vip', 'parceria', 'arqos']);
    await act(async () => second.reject());
    expect(ticked()).toEqual(['vip']);
  });

  it('shows a locked label ticked and disabled, and leaves the others alone', () => {
    const { cell } = render({ labels: ['vip', 'arqos'], lockedLabels: ['arqos'] });
    expect(cell('arqos').props).toMatchObject({ isActive: true, isDisabled: true });
    expect(cell('vip').props.isDisabled).toBe(false);
  });

  it('lets a locked label be added while it is not selected', () => {
    const { cell } = render({ lockedLabels: ['arqos'] });
    expect(cell('arqos').props).toMatchObject({ isActive: false, isDisabled: false });
  });

  it('shows the labels without the picker when read-only', () => {
    const { renderer } = render({ readOnly: true });
    const types = renderer.root.findAll(() => true).map(node => node.type as unknown);
    expect(types).toContain('LabelItem');
    expect(types).not.toContain('Sheet');
    expect(types).not.toContain('Pressable');
  });
});
