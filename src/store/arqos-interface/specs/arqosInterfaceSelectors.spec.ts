import type { RootState } from '@/store';

import { interfaceKey, selectNovaInterface, selectPodeUsarNova } from '../arqosInterfaceSelectors';

let mockEnabled = true;
jest.mock('@/constants/arqos', () => ({
  get ARQOS_LEADS_ENABLED() {
    return mockEnabled;
  },
}));

const SERVER = 'https://atendimento.arqos.online/';
const KEY = `${SERVER}|7|1`;

const buildState = ({
  access = {},
  preference = {},
  user = { id: 7, account_id: 1 },
}: {
  access?: Record<string, boolean>;
  preference?: Record<string, boolean>;
  user?: { id: number; account_id: number } | null;
} = {}) =>
  ({
    auth: { user },
    settings: { installationUrl: SERVER },
    arqosInterface: { access, preference },
  }) as unknown as RootState;

beforeEach(() => {
  mockEnabled = true;
});

describe('interfaceKey', () => {
  it('joins the server, the user and the account', () => {
    expect(interfaceKey(buildState())).toBe(KEY);
  });

  it('is null without a user', () => {
    expect(interfaceKey(buildState({ user: null }))).toBeNull();
  });
});

describe('selectPodeUsarNova', () => {
  it('is false until the server answers, then follows the answer', () => {
    expect(selectPodeUsarNova(buildState())).toBe(false);
    expect(selectPodeUsarNova(buildState({ access: { [KEY]: false } }))).toBe(false);
    expect(selectPodeUsarNova(buildState({ access: { [KEY]: true } }))).toBe(true);
  });

  it('is false without a user and when the app turns the interface off', () => {
    const access = { [KEY]: true };
    expect(selectPodeUsarNova(buildState({ access, user: null }))).toBe(false);
    mockEnabled = false;
    expect(selectPodeUsarNova(buildState({ access }))).toBe(false);
  });
});

describe('selectNovaInterface', () => {
  const on = { [KEY]: true };

  it('is off by default', () => {
    expect(selectNovaInterface(buildState())).toBe(false);
  });

  it('needs the app switch, the access and the preference', () => {
    expect(selectNovaInterface(buildState({ access: on, preference: on }))).toBe(true);
    expect(selectNovaInterface(buildState({ access: on }))).toBe(false);
    expect(selectNovaInterface(buildState({ preference: on }))).toBe(false);
    expect(selectNovaInterface(buildState({ access: { [KEY]: false }, preference: on }))).toBe(
      false,
    );
    mockEnabled = false;
    expect(selectNovaInterface(buildState({ access: on, preference: on }))).toBe(false);
  });

  it.each([
    ['account', `${SERVER}|7|2`],
    ['user', `${SERVER}|8|1`],
    ['server', 'https://outro.example.com/|7|1'],
  ])('ignores the access and the preference of another %s', (_, other) => {
    const elsewhere = { [other]: true };
    expect(selectNovaInterface(buildState({ access: elsewhere, preference: on }))).toBe(false);
    expect(selectNovaInterface(buildState({ access: on, preference: elsewhere }))).toBe(false);
  });
});
