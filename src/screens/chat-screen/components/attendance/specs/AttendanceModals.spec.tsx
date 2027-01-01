import React from 'react';
import { AccessibilityInfo, Keyboard, Modal, Platform, ScrollView, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { AdiarModal } from '../AdiarModal';
import { AgendarVisitaModal } from '../AgendarVisitaModal';
import { AttendanceModalShell } from '../ConfirmModal';

jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@/theme/useTailwind', () => ({
  useTailwind: () => ({
    style: (...classes: string[]) => ({ classes: classes.filter(Boolean).join(' ') }),
    color: () => '',
    isDark: false,
  }),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));

let tree: ReactTestRenderer;
const render = (element: React.ReactElement) =>
  act(async () => {
    tree = create(element);
  });
beforeAll(async () => {
  await render(<Modal visible />);
  await act(async () => tree.unmount());
}, 60_000);
afterEach(() => act(async () => tree.unmount()));

const noop = () => {};
const empty = { data: '', hora: '', empreendimento: '' };
const visita = (props: object) => (
  <AgendarVisitaModal
    visible
    submitting={false}
    error="Não deu."
    initial={empty}
    prefilling={false}
    onClearError={noop}
    onSubmit={noop}
    onCancel={noop}
    {...props}
  />
);
const errors = () => tree.root.findAllByType(Text).filter(n => n.props.children === 'Não deu.');

describe('AttendanceModalShell', () => {
  const shell = (props: object) => (
    <AttendanceModalShell visible title="T" submitting={false} onCancel={noop} {...props}>
      <Text>corpo</Text>
    </AttendanceModalShell>
  );

  it('without an error is the same as before', async () => {
    await render(shell({}));
    const before = JSON.stringify(tree.toJSON());
    await act(async () => tree.update(shell({ error: null })));
    expect(JSON.stringify(tree.toJSON())).toBe(before);
    expect(tree.root.findAllByProps({ accessibilityRole: 'alert' })).toHaveLength(0);
  });

  it('puts the error between the content and the buttons, and announces it', async () => {
    await render(shell({ error: 'Não deu.', scroll: true, cancelLabel: 'Sair' }));
    const order = tree.root.findAllByType(Text).map(n => n.props.children);
    expect(order).toEqual(['T', 'corpo', 'Não deu.', 'Sair']);
    expect(errors()[0].props).toMatchObject({
      accessibilityRole: 'alert',
      accessibilityLiveRegion: 'polite',
    });
  });

  describe('to VoiceOver, which ignores the live region', () => {
    // React Native's jest setup already mocks it.
    const announce = jest.mocked(AccessibilityInfo.announceForAccessibility);
    beforeEach(() => {
      announce.mockClear();
      jest.replaceProperty(Platform, 'OS', 'ios');
    });
    afterEach(() => jest.restoreAllMocks());
    const show = (props: object) => act(async () => tree.update(shell(props)));
    const said = () => announce.mock.calls.map(([sentence]) => sentence);

    it('says the error once when it appears, changes or comes back', async () => {
      await render(shell({}));
      expect(said()).toEqual([]);
      await show({ error: 'Não deu.' });
      await show({ error: 'Não deu.', submitting: true });
      expect(said()).toEqual(['Não deu.']);
      await show({ error: 'Outra.' });
      await show({ error: null });
      expect(said()).toEqual(['Não deu.', 'Outra.']);
      await show({ error: 'Outra.' });
      expect(said()).toEqual(['Não deu.', 'Outra.', 'Outra.']);
    });

    it('waits for the modal to be visible', async () => {
      await render(shell({ error: 'Não deu.', visible: false }));
      expect(said()).toEqual([]);
      await show({ error: 'Não deu.' });
      expect(said()).toEqual(['Não deu.']);
    });

    it('leaves Android to its live region', async () => {
      jest.replaceProperty(Platform, 'OS', 'android');
      await render(shell({ error: 'Não deu.' }));
      expect(said()).toEqual([]);
    });
  });
});

describe('AgendarVisitaModal', () => {
  it('says the error out of the scroll in the new interface', async () => {
    await render(visita({ nova: true }));
    expect(errors()).toHaveLength(1);
    const scrolled = tree.root.findByType(ScrollView).findAllByType(Text);
    expect(scrolled.map(n => n.props.children)).not.toContain('Não deu.');
  });

  it('is the one of today without it', async () => {
    await render(visita({}));
    expect(errors()).toHaveLength(1);
    expect(errors()[0].props.style.classes).toBe('mt-2 text-sm text-ruby-800');
    expect(errors()[0].props.accessibilityLiveRegion).toBeUndefined();
    expect(tree.root.findAllByType(ScrollView)).toHaveLength(0);
  });
});

it('only the motivo modal closes the keyboard to open a list', async () => {
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(noop);
  const openList = (label: string) =>
    act(async () =>
      tree.root
        .findAll(({ props }) => String(props.accessibilityLabel).startsWith(label))
        .find(({ props }) => typeof props.onPress === 'function')!
        .props.onPress(),
    );

  await render(visita({}));
  await openList('ATTENDANCE.AGENDAR_MODAL.EMPREENDIMENTO');
  expect(dismiss).not.toHaveBeenCalled();
  await act(async () => tree.unmount());

  await render(
    <AdiarModal
      scope="AGUARDAR_MODAL"
      nova
      visible
      submitting={false}
      minimo={5}
      error={null}
      onClearError={noop}
      onSubmit={noop}
      onCancel={noop}
    />,
  );
  await openList('ATTENDANCE.AGUARDAR_MODAL.EMPREENDIMENTO');
  expect(dismiss).toHaveBeenCalledTimes(1);
  dismiss.mockRestore();
});
