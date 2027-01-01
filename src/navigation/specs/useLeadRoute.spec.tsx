import { combineReducers, configureStore, type UnknownAction } from '@reduxjs/toolkit';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import arqosInterfaceReducer, {
  accessDenied,
  setPreference,
} from '@/store/arqos-interface/arqosInterfaceSlice';
import { setAccount } from '@/store/auth/authSlice';
import { fetchLeads, STALE } from '@/store/lead/leadActions';
import { leadReload } from '@/store/lead/leadReload';
import leadReducer from '@/store/lead/leadSlice';
import type { Lead } from '@/store/lead/leadTypes';

import { useLeadRoute } from '../useLeadRoute';

// Real store; the reloads have their own spec and here are only asked for.
let mockStore: ReturnType<typeof criarStore>;
jest.mock('@/hooks', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useSyncExternalStore } = require('react');
  return {
    useAppSelector: (selector: (state: unknown) => unknown) =>
      useSyncExternalStore(mockStore.subscribe, () => selector(mockStore.getState())),
  };
});

const SERVIDOR = 'https://atendimento.arqos.online/';
const chave = (conta: number) => `${SERVIDOR}|7|${conta}`;
const reducer = combineReducers({
  auth: (state: { user: object } = { user: { id: 7, account_id: 1 } }, action: UnknownAction) =>
    setAccount.match(action) ? { user: { id: 7, account_id: action.payload } } : state,
  settings: (state = { installationUrl: SERVIDOR }) => state,
  arqosInterface: arqosInterfaceReducer,
  leads: leadReducer,
});
const criarStore = (nova: boolean) =>
  configureStore({
    reducer,
    preloadedState: {
      arqosInterface: {
        access: { [chave(1)]: nova, [chave(2)]: nova },
        preference: { [chave(1)]: nova, [chave(2)]: nova },
      },
    } as never,
  });

const pedir = (accountId = 1) =>
  mockStore.dispatch({ type: fetchLeads.pending.type, meta: { accountId } });
const chegar = (...ids: number[]) =>
  mockStore.dispatch({
    type: fetchLeads.fulfilled.type,
    payload: {
      leads: ids.map(display_id => ({ display_id }) as Lead),
      vendidos: [],
      geradoEm: '2026-12-29T13:00:00Z',
    },
  });
const falhar = (payload?: string) =>
  mockStore.dispatch({ type: fetchLeads.rejected.type, error: {}, payload });

let tree: ReactTestRenderer;
let reloadNow: jest.SpyInstance;
/** Every answer the screen was drawn with, without repeats in a row. */
let vistas: string[];
const Sonda = ({ id }: { id: number }) => {
  const situacao = useLeadRoute(id);
  if (vistas[vistas.length - 1] !== situacao) vistas.push(situacao);
  return null;
};
const abrir = async (id: number, { nova = true, antes = () => {} } = {}) => {
  mockStore = criarStore(nova);
  antes();
  await act(async () => {
    tree = create(<Sonda id={id} />);
  });
};
const reabrir = (id: number) => act(async () => tree.update(<Sonda id={id} />));
const fazer = (acao: () => unknown) => act(async () => void acao());
const passar = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
/** The next reloads stay in progress until told to end. */
const segurarRecarga = () => {
  let terminar!: () => void;
  reloadNow.mockReturnValue(new Promise<void>(resolve => (terminar = resolve)));
  return () => terminar();
};
const carregada = (...ids: number[]) => ({
  antes: () => {
    pedir();
    chegar(...ids);
  },
});

beforeEach(() => {
  jest.useFakeTimers();
  vistas = [];
  reloadNow = jest.spyOn(leadReload, 'reloadNow').mockResolvedValue();
});
afterEach(() => {
  act(() => tree.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('interface antiga', () => {
  it('é a conversa na hora, sem pedir nada nem esperar', async () => {
    await abrir(20, { nova: false });
    await passar(10_000);

    expect(vistas).toEqual(['conversa']);
    expect(reloadNow).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('continua a conversa mesmo com o lead na lista', async () => {
    await abrir(20, { nova: false, ...carregada(20) });
    expect(vistas).toEqual(['conversa']);
  });

  it('ligar a nova com a conversa aberta não troca a tela', async () => {
    await abrir(20, { nova: false, ...carregada(20) });
    await fazer(() => {
      mockStore.dispatch({
        type: 'arqosInterface/checkAccess/fulfilled',
        payload: { key: chave(1), podeUsar: true },
      });
      mockStore.dispatch(setPreference({ key: chave(1), on: true }));
    });
    expect(vistas).toEqual(['conversa']);
  });
});

describe('com a lista carregada', () => {
  it('lead da lista abre na hora, sem recarregar', async () => {
    await abrir(20, carregada(19, 20));
    await passar(10_000);

    expect(vistas).toEqual(['lead']);
    expect(reloadNow).not.toHaveBeenCalled();
  });

  it('fora dela, recarrega uma vez e abre o lead que chegou', async () => {
    const terminar = segurarRecarga();
    await abrir(20, carregada(19));
    expect(vistas).toEqual(['conferindo']);

    await fazer(() => {
      chegar(19, 20);
      terminar();
    });
    expect(vistas).toEqual(['conferindo', 'lead']);
    expect(reloadNow).toHaveBeenCalledTimes(1);
  });

  it('fora dela também depois de recarregar, abre a conversa', async () => {
    const terminar = segurarRecarga();
    await abrir(20, carregada(19));
    // Another reload may end first: only the one asked for decides.
    await fazer(() => chegar(18));
    expect(vistas).toEqual(['conferindo']);

    await fazer(() => {
      chegar(19);
      terminar();
    });
    expect(vistas).toEqual(['conferindo', 'conversa']);
    await passar(10_000);
    expect(reloadNow).toHaveBeenCalledTimes(1);
  });

  it('a recarga que falha abre a conversa', async () => {
    const terminar = segurarRecarga();
    await abrir(20, carregada(19));
    await fazer(() => {
      falhar();
      terminar();
    });
    expect(vistas).toEqual(['conferindo', 'conversa']);
  });

  it('o erro de uma carga anterior não dispensa a recarga', async () => {
    const terminar = segurarRecarga();
    await abrir(20, {
      antes: () => {
        pedir();
        chegar(19);
        falhar();
      },
    });
    expect(vistas).toEqual(['conferindo']);
    await fazer(() => {
      chegar(20);
      terminar();
    });
    expect(vistas).toEqual(['conferindo', 'lead']);
  });
});

describe('antes da primeira lista', () => {
  // A push opens the app: the screen is drawn before the first load even starts.
  it('espera por ela, sem pedir outra', async () => {
    await abrir(20);
    await fazer(() => pedir());
    expect(vistas).toEqual(['conferindo']);

    await fazer(() => chegar(20));
    expect(vistas).toEqual(['conferindo', 'lead']);
    expect(reloadNow).not.toHaveBeenCalled();
  });

  it('sem o lead nela, abre a conversa', async () => {
    await abrir(20, { antes: () => pedir() });
    await fazer(() => chegar(19));
    expect(vistas).toEqual(['conferindo', 'conversa']);
    expect(reloadNow).not.toHaveBeenCalled();
  });

  it('se ela falha, abre a conversa', async () => {
    await abrir(20, { antes: () => pedir() });
    await fazer(() => falhar());
    expect(vistas).toEqual(['conferindo', 'conversa']);
  });

  it('uma carga trocada por outra não decide', async () => {
    await abrir(20, { antes: () => pedir() });
    await fazer(() => falhar(STALE));
    await fazer(() => chegar(20));
    expect(vistas).toEqual(['conferindo', 'lead']);
  });
});

describe('espera', () => {
  it.each([
    ['a primeira lista', { antes: () => void pedir() }],
    ['a recarga', carregada(19)],
  ])('depois de 4 s por %s abre a conversa, e a resposta tardia não troca a tela', async (_, o) => {
    const terminar = segurarRecarga();
    await abrir(20, o);
    await passar(3_999);
    expect(vistas).toEqual(['conferindo']);
    await passar(1);
    expect(vistas).toEqual(['conferindo', 'conversa']);

    await fazer(() => {
      chegar(20);
      terminar();
    });
    expect(vistas).toEqual(['conferindo', 'conversa']);
  });
});

describe('com o lead aberto', () => {
  it('sair da lista vira "saiu", e assim fica', async () => {
    await abrir(20, carregada(20));
    await fazer(() => chegar(19));
    expect(vistas).toEqual(['lead', 'saiu']);

    await fazer(() => chegar(20));
    expect(vistas).toEqual(['lead', 'saiu']);
  });

  it('o erro da lista mantém o lead', async () => {
    await abrir(20, carregada(20));
    await fazer(() => falhar());
    expect(vistas).toEqual(['lead']);
  });

  // Signing in again empties the list: it is not known yet whether the lead left.
  it('a lista esvaziada espera a próxima', async () => {
    await abrir(20, carregada(20));
    await fazer(() => {
      mockStore.dispatch({ type: 'auth/loginWithSso/fulfilled' });
      pedir();
    });
    expect(vistas).toEqual(['lead']);
    await fazer(() => chegar(20));
    expect(vistas).toEqual(['lead']);
  });

  it('perder o acesso à nova interface volta para a conversa', async () => {
    await abrir(20, carregada(20));
    await fazer(() => mockStore.dispatch(accessDenied({ key: chave(1) })));
    expect(vistas).toEqual(['lead', 'conversa']);
  });
});

describe('decide de novo', () => {
  it('com outra conversa, sem mostrar a resposta da anterior', async () => {
    const terminar = segurarRecarga();
    await abrir(20, carregada(20));
    await reabrir(21);
    expect(vistas).toEqual(['lead', 'conferindo']);
    expect(reloadNow).toHaveBeenCalledTimes(1);

    await fazer(terminar);
    expect(vistas).toEqual(['lead', 'conferindo', 'conversa']);
    await reabrir(20);
    expect(vistas).toEqual(['lead', 'conferindo', 'conversa', 'lead']);
  });

  it('a recarga pedida para a anterior não decide a nova', async () => {
    const terminarPrimeira = segurarRecarga();
    await abrir(20, carregada(19));
    segurarRecarga();
    await reabrir(21);
    await fazer(terminarPrimeira);
    expect(vistas).toEqual(['conferindo']);

    // And the 4 s count from the new one.
    await passar(4_000);
    expect(vistas).toEqual(['conferindo', 'conversa']);
  });

  it('com outra conta, onde o mesmo número é outra conversa', async () => {
    await abrir(20, carregada(20));
    await fazer(() => mockStore.dispatch(setAccount(2)));
    expect(vistas).toEqual(['lead', 'conferindo']);

    await fazer(() => pedir(2));
    await fazer(() => chegar(21));
    expect(vistas).toEqual(['lead', 'conferindo', 'conversa']);
  });

  it('a lista de outra conta não vale', async () => {
    await abrir(20, {
      antes: () => {
        pedir(2);
        chegar(20);
      },
    });
    expect(vistas).toEqual(['conferindo']);
    await fazer(() => {
      pedir(1);
      chegar(20);
    });
    expect(vistas).toEqual(['conferindo', 'lead']);
  });
});
