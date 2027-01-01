import React from 'react';
import { AppState, Modal, Platform, ScrollView, Text } from 'react-native';
import { configureStore } from '@reduxjs/toolkit';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import en from '@/i18n/en.json';
import ptBR from '@/i18n/pt_BR.json';
import {
  askCallChoice,
  type CallChoice,
  type CallChoiceBox,
  type CallChoiceWork,
} from '@/utils/callChoiceEvents';

import { CallChoiceHost } from '../CallChoiceHost';

let mockTexts: unknown;
let mockTheme: 'light' | 'dark' = 'light';
jest.mock('@/i18n', () => ({
  __esModule: true,
  default: {
    t: (key: string) =>
      key.split('.').reduce((tree, part) => (tree as Record<string, unknown>)?.[part], mockTexts),
  },
}));
jest.mock('react-native-reanimated', () => {
  const { Text, View } = jest.requireActual('react-native');
  return { __esModule: true, default: { Text, View } };
});
const mockDismissSheets = jest.fn();
jest.mock('@lodev09/react-native-true-sheet', () => ({
  TrueSheet: { dismissAll: () => mockDismissSheets() },
}));
jest.mock('react-redux', () => ({ useStore: () => mockStore }));
jest.mock('@/theme/appearance', () => ({ useAppAppearance: () => mockTheme }));
jest.mock('@/utils', () => ({
  useHaptic: () => undefined,
  useScaleAnimation: () => ({ handlers: {}, animatedStyle: {} }),
}));

const ALTERNATE_WZZ: CallChoiceBox = { kind: 'permission', alternateProvider: 'wzz' };
const FREE = { calls: [], placingCall: null, isJoining: false };
const INITIAL = { auth: { user: { id: 1, account_id: 1 } }, calls: FREE };
const makeStore = () =>
  configureStore({
    reducer: (state: unknown = INITIAL, action: { type: string; state?: object }) =>
      action.type === 'set' ? { ...(state as object), ...action.state } : state,
  });

let mockStore: ReturnType<typeof makeStore>;
let tree: ReactTestRenderer;
let appStateChanged: (state: string) => void;
let chosen: CallChoice[];

const flush = () => act(async () => {});
const set = (state: object) => act(async () => void mockStore.dispatch({ type: 'set', state }));
// Without its onShow, as when iOS refuses the modal.
const request = (box: CallChoiceBox, work?: CallChoiceWork, lead?: string) =>
  act(async () => {
    askCallChoice(box, work, lead).then(choice => chosen.push(choice));
  });
const ask = async (box: CallChoiceBox, work?: CallChoiceWork, lead?: string) => {
  await request(box, work, lead);
  await act(async () => tree.root.findAllByType(Modal)[0]?.props.onShow());
};
const modal = () => tree.root.findByType(Modal);
const isOpen = () => tree.root.findAllByType(Modal).some(({ props }) => props.visible);
const texts = () =>
  tree.root
    .findAllByType(Text)
    .map(({ props }) => props.children)
    .filter(text => typeof text === 'string');
const buttons = () =>
  tree.root.findAll(
    node =>
      typeof node.type !== 'string' &&
      node.props.accessibilityRole === 'button' &&
      typeof node.props.onPress === 'function' &&
      !node.parent?.props.onPress,
  );
const press = (node: ReactTestInstance) => act(async () => node.props.onPress());
const pressText = (label: string) =>
  press(buttons().find(node => node.findAllByType(Text).some(t => t.props.children === label))!);
const info = () => buttons().find(node => node.props.accessibilityLabel);

beforeEach(async () => {
  jest.useFakeTimers();
  mockTexts = en;
  mockTheme = 'light';
  chosen = [];
  mockDismissSheets.mockReset().mockResolvedValue(undefined);
  mockStore = makeStore();
  jest.replaceProperty(Platform, 'OS', 'android');
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    appStateChanged = next => {
      AppState.currentState = next as typeof AppState.currentState;
      listener(next as typeof AppState.currentState);
    };
    return { remove: jest.fn() } as never;
  });
  await act(async () => {
    tree = create(<CallChoiceHost />);
  });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const PT = {
  ask: 'Pedir autorização',
  use: 'Usar número alternativo',
  cancel: 'Cancelar',
  infoWzz:
    'O número alternativo é outra linha de WhatsApp desta caixa de entrada. A ligação sai por ela na hora, sem depender da autorização do lead, mas ele verá um número diferente do desta conversa. A ligação fica registrada nesta mesma conversa.',
  infoMeta:
    'O número alternativo é outra linha de WhatsApp desta caixa de entrada. O lead verá um número diferente do desta conversa e também precisa autorizar ligações desse número. A ligação fica registrada nesta mesma conversa.',
};
const EN = {
  ask: 'Ask for permission',
  use: 'Use alternate number',
  cancel: 'Cancel',
  infoWzz:
    "The alternate number is another WhatsApp line of this inbox. The call goes out through it right away, without the lead's permission, but the lead will see a number different from this conversation's. The call is recorded in this same conversation.",
  infoMeta:
    "The alternate number is another WhatsApp line of this inbox. The lead will see a number different from this conversation's and must also allow calls from that number. The call is recorded in this same conversation.",
};
type LineFailedReason = Extract<CallChoiceBox, { kind: 'line_failed' }>['reason'];
const failed = (reason: LineFailedReason) => ({ kind: 'line_failed', reason }) as const;
const PT_LINE = 'Deseja ligar pelo número alternativo? O lead verá outro número.';
const EN_LINE = 'Call through the alternate number? The lead will see another number.';
const BOXES: [string, CallChoiceBox, string[], string[]][] = [
  [
    'permission',
    ALTERNATE_WZZ,
    [
      'O lead ainda não autorizou ligações',
      'Deseja pedir autorização ou usar o número alternativo?',
      PT.ask,
      PT.use,
      PT.cancel,
    ],
    [
      'The lead has not allowed calls yet',
      'Ask for permission or use the alternate number?',
      EN.ask,
      EN.use,
      EN.cancel,
    ],
  ],
  [
    'Meta alternate',
    { kind: 'meta_alternate' },
    [
      'Ligação pela Meta',
      'Esta ligação será completada pela Meta. É necessário pedir autorização ao lead para a ligação. Continuar?',
      'Continuar',
      PT.cancel,
    ],
    [
      'Call through Meta',
      'This call will be completed through Meta. The lead must be asked for permission to be called. Continue?',
      'Continue',
      EN.cancel,
    ],
  ],
  [
    'disconnected line',
    failed('line_disconnected'),
    ['A linha principal está desconectada do WhatsApp', PT_LINE, PT.use, PT.cancel],
    ['The main line is disconnected from WhatsApp', EN_LINE, EN.use, EN.cancel],
  ],
  [
    'invalid access',
    failed('line_token_invalid'),
    ['A linha principal está com o acesso inválido', PT_LINE, PT.use, PT.cancel],
    ["The main line's access is invalid", EN_LINE, EN.use, EN.cancel],
  ],
  [
    'service down',
    failed('provider_unreachable'),
    ['O serviço da linha principal está fora do ar', PT_LINE, PT.use, PT.cancel],
    ["The main line's service is down", EN_LINE, EN.use, EN.cancel],
  ],
  [
    'failure of the provider',
    failed('provider_error'),
    ['Não foi possível completar a ligação pela linha principal', PT_LINE, PT.use, PT.cancel],
    ['The call could not be completed through the main line', EN_LINE, EN.use, EN.cancel],
  ],
];

describe.each(['light', 'dark'] as const)('in the %s theme', theme => {
  it.each(BOXES)('shows the box: %s', async (_, box, portuguese, english) => {
    mockTheme = theme;
    mockTexts = ptBR;
    await ask(box);
    expect(isOpen()).toBe(true);
    expect(texts()).toEqual(portuguese);
    expect(!!info()).toBe(box.kind === 'permission');
    await pressText(PT.cancel);
    mockTexts = en;
    await ask(box);
    expect(texts()).toEqual(english);
  });

  it.each(['Ana', '+5511999990000'])('names the lead %s above the title', async lead => {
    mockTheme = theme;
    for (const [, box, , english] of BOXES) {
      await ask(box, undefined, lead);
      expect(texts()).toEqual([lead, ...english]);
      const label = tree.root.findAllByType(Text)[0];
      expect(label.props.numberOfLines).toBe(1);
      const title = tree.root.findAllByType(Text)[1];
      expect(label.props.style.color).toBeTruthy();
      expect(label.props.style.color).not.toBe(title.props.style.color);
      await pressText(EN.cancel);
    }
  });

  it('paints the sheet and its title for the theme', async () => {
    mockTheme = theme;
    await ask(ALTERNATE_WZZ);
    const sheet = JSON.stringify(tree.toJSON());
    expect(sheet.includes('#1C1C1E')).toBe(theme === 'dark');
  });
});

it.each([
  ['wzz', PT.infoWzz, EN.infoWzz],
  ['meta', PT.infoMeta, EN.infoMeta],
] as const)('explains the %s alternate behind the (i)', async (provider, portuguese, english) => {
  for (const [table, expected] of [
    [ptBR, portuguese],
    [en, english],
  ] as const) {
    mockTexts = table;
    await ask({ kind: 'permission', alternateProvider: provider });
    expect(texts()).not.toContain(expected);
    expect(info()!.props.accessibilityState).toEqual({ expanded: false });
    await press(info()!);
    expect(texts()).toContain(expected);
    expect(info()!.props.accessibilityState).toEqual({ expanded: true });
    await press(info()!);
    expect(texts()).not.toContain(expected);
    await act(async () => modal().props.onRequestClose());
  }
  expect(chosen).toEqual(['cancel', 'cancel']);
});

it('answers with the button tapped, once', async () => {
  await ask(ALTERNATE_WZZ);
  await pressText(EN.ask);
  await ask(ALTERNATE_WZZ);
  await pressText(EN.use);
  await ask({ kind: 'meta_alternate' });
  await pressText('Continue');
  await ask({ kind: 'meta_alternate' });
  await act(async () => modal().props.onRequestClose());
  expect(chosen).toEqual(['ask', 'alternate', 'continue', 'cancel']);
  expect(isOpen()).toBe(false);
});

it('refuses a box while another is open', async () => {
  await ask(ALTERNATE_WZZ);
  await ask({ kind: 'meta_alternate' });
  expect(chosen).toEqual(['unavailable']);
  expect(texts()).toContain('The lead has not allowed calls yet');
  await pressText(EN.use);
  expect(chosen).toEqual(['unavailable', 'alternate']);
});

const inbound = { callSid: 'in', callDirection: 'inbound', isActive: false };
const INTERRUPTIONS: [string, () => Promise<unknown>][] = [
  ['a call arrives', () => set({ calls: { ...FREE, calls: [inbound] } })],
  ['a call is placed', () => set({ calls: { ...FREE, placingCall: { provider: 'whatsapp' } } })],
  ['a call is being answered', () => set({ calls: { ...FREE, isJoining: true } })],
  ['the user logs out', () => set({ auth: { user: null } })],
  ['the account changes', () => set({ auth: { user: { id: 1, account_id: 2 } } })],
  ['the app leaves the foreground', () => act(async () => appStateChanged('background'))],
];

it.each(INTERRUPTIONS)('closes with cancel when %s', async (_, interrupt) => {
  await ask(ALTERNATE_WZZ);
  await interrupt();
  expect(isOpen()).toBe(false);
  expect(chosen).toEqual(['cancel']);
});

it('stays open for a change that does not matter, or while the app is only inactive', async () => {
  await ask(ALTERNATE_WZZ);
  await set({ settings: {} });
  await act(async () => appStateChanged('inactive'));
  expect(isOpen()).toBe(true);
  expect(chosen).toEqual([]);
});

it('does not open during a call or in the background', async () => {
  await set({ calls: { ...FREE, calls: [inbound] } });
  await ask(ALTERNATE_WZZ);
  await set({ calls: FREE });
  await act(async () => appStateChanged('background'));
  await ask(ALTERNATE_WZZ);
  await act(async () => appStateChanged('active'));
  expect(isOpen()).toBe(false);
  expect(chosen).toEqual(['unavailable', 'unavailable']);
});

it('answers cancel when it goes away with the logged-in screens, unavailable without a host', async () => {
  await ask(ALTERNATE_WZZ);
  await act(async () => tree.unmount());
  await flush();
  expect(chosen).toEqual(['cancel']);
  await request(ALTERNATE_WZZ);
  expect(chosen).toEqual(['cancel', 'unavailable']);
});

describe('on iOS, which drops a modal presented while another closes', () => {
  beforeEach(() => void jest.replaceProperty(Platform, 'OS', 'ios'));

  it('answers only once the box has fully closed, so the next one can open', async () => {
    await ask(ALTERNATE_WZZ);
    await pressText(EN.use);
    expect(modal().props.visible).toBe(false);
    expect(chosen).toEqual([]);
    // Still closing: counts as open.
    await ask({ kind: 'meta_alternate' });
    expect(chosen).toEqual(['unavailable']);
    expect(isOpen()).toBe(false);

    await act(async () => modal().props.onDismiss());
    expect(chosen).toEqual(['unavailable', 'alternate']);
    await ask({ kind: 'meta_alternate' });
    expect(isOpen()).toBe(true);
    expect(texts()).toContain('Call through Meta');
    // The limit of the first one does not close the second.
    await act(async () => void jest.advanceTimersByTime(5_000));
    expect(isOpen()).toBe(true);
  });

  it.each(INTERRUPTIONS)('takes the answer back when %s while it closes', async (_, interrupt) => {
    await ask(ALTERNATE_WZZ);
    await pressText(EN.use);
    await interrupt();
    await act(async () => modal().props.onDismiss());
    expect(chosen).toEqual(['cancel']);
  });

  it('takes it back also when the interruption is over before the box is gone', async () => {
    await ask(ALTERNATE_WZZ);
    await pressText(EN.use);
    await act(async () => appStateChanged('background'));
    await act(async () => appStateChanged('active'));
    await act(async () => modal().props.onDismiss());
    expect(chosen).toEqual(['cancel']);
  });

  it('does not wait forever for the end of the closing', async () => {
    await ask(ALTERNATE_WZZ);
    await pressText(EN.use);
    await act(async () => void jest.advanceTimersByTime(1_000));
    expect(chosen).toEqual(['alternate']);
  });
});

describe('a box that may not appear', () => {
  beforeEach(() => void jest.replaceProperty(Platform, 'OS', 'ios'));

  it('closes the sheets first, and opens once they are gone', async () => {
    let gone!: () => void;
    mockDismissSheets.mockReturnValue(new Promise<void>(resolve => (gone = resolve)));
    await request(ALTERNATE_WZZ);
    expect(mockDismissSheets).toHaveBeenCalledTimes(1);
    expect(isOpen()).toBe(false);
    await act(async () => gone());
    expect(isOpen()).toBe(true);
  });

  it('opens when the sheets could not be closed', async () => {
    mockDismissSheets.mockRejectedValue(new Error('no sheet'));
    await request(ALTERNATE_WZZ);
    expect(isOpen()).toBe(true);
  });

  it.each([
    ['iOS refuses it', () => mockDismissSheets.mockResolvedValue(undefined)],
    ['the sheets never close', () => mockDismissSheets.mockReturnValue(new Promise(() => {}))],
  ])('is unavailable when %s, and the next one opens', async (_, arrange) => {
    arrange();
    await request(ALTERNATE_WZZ);
    await act(async () => void jest.advanceTimersByTime(1_900));
    expect(chosen).toEqual([]);
    await act(async () => void jest.advanceTimersByTime(200));
    expect(chosen).toEqual(['unavailable']);
    expect(tree.root.findAllByType(Modal)).toEqual([]);
    mockDismissSheets.mockResolvedValue(undefined);
    await ask(ALTERNATE_WZZ);
    await act(async () => void jest.advanceTimersByTime(5_000));
    expect(isOpen()).toBe(true);
  });
});

it.each(INTERRUPTIONS)('is cancelled when %s before it appears', async (_, interrupt) => {
  await request(ALTERNATE_WZZ);
  await interrupt();
  await act(async () => void jest.advanceTimersByTime(5_000));
  expect(chosen).toEqual(['cancel']);
});

describe('a choice with work to do', () => {
  const slow = () => {
    let finish!: () => void;
    let fail!: (error: Error) => void;
    const work = jest.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          finish = resolve;
          fail = reject;
        }),
    );
    return { work, finish: () => finish(), fail: () => fail(new Error('bug')) };
  };
  const states = () => buttons().map(({ props }) => props.accessibilityState);

  it('shows the progress on its button, with the box open, until the work ends', async () => {
    const { work, finish } = slow();
    await ask(ALTERNATE_WZZ, { ask: work });
    await pressText(EN.ask);
    expect(isOpen()).toBe(true);
    expect(states().slice(1)).toEqual([
      { disabled: true, busy: true },
      { disabled: true, busy: false },
      { disabled: true, busy: false },
    ]);
    await pressText(EN.use);
    await act(async () => modal().props.onRequestClose());
    expect(chosen).toEqual([]);
    await act(async () => finish());
    expect(isOpen()).toBe(false);
    expect(chosen).toEqual(['ask']);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('closes also when the work fails', async () => {
    const { work, fail } = slow();
    await ask(ALTERNATE_WZZ, { ask: work });
    await pressText(EN.ask);
    await act(async () => fail());
    expect(chosen).toEqual(['ask']);
  });

  it('starts no work for another choice', async () => {
    const { work } = slow();
    await ask(ALTERNATE_WZZ, { ask: work });
    await pressText(EN.use);
    expect(chosen).toEqual(['alternate']);
    expect(work).not.toHaveBeenCalled();
  });

  it.each(INTERRUPTIONS)('is cancelled for good when %s meanwhile', async (_, interrupt) => {
    const { work, finish } = slow();
    await ask(ALTERNATE_WZZ, { ask: work });
    await pressText(EN.ask);
    await interrupt();
    expect(chosen).toEqual(['cancel']);
    await act(async () => finish());
    expect(chosen).toEqual(['cancel']);
    expect(isOpen()).toBe(false);
  });
});

it('keeps the buttons in the scroll area, so that large texts do not squeeze each other', async () => {
  await ask(ALTERNATE_WZZ);
  const scroll = tree.root.findByType(ScrollView);
  const inside = scroll.findAllByType(Text).map(({ props }) => props.children);
  expect(inside).toEqual(expect.arrayContaining([EN.ask, EN.use, EN.cancel]));
});
