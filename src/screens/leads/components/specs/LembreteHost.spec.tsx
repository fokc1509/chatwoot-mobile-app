import { configureStore } from '@reduxjs/toolkit';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import React from 'react';
import { Modal, Platform, ScrollView, Text, TextInput } from 'react-native';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

import { apiService } from '@/services/APIService';
import { leadReload } from '@/store/lead/leadReload';
import { showToast } from '@/utils/toastUtils';

import { LembreteProvider, useLembrete } from '../LembreteHost';

// Real texts; only the server, the native picker and the attendance flows are fake.
jest.mock('@/services/APIService', () => ({
  apiService: { get: jest.fn(), post: jest.fn(), delete: jest.fn() },
}));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@/theme/useTailwind', () => ({
  useTailwind: () => ({ style: () => ({}), color: () => '', isDark: false }),
}));
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: 'DateTimePicker',
  DateTimePickerAndroid: { open: jest.fn(), dismiss: jest.fn(async () => true) },
}));
jest.mock('@/components-next/common/sheet/Sheet', () => ({ Sheet: 'Sheet' }));
const mockAbrirFluxo = jest.fn();
jest.mock('@/screens/chat-screen/components/attendance/AttendanceFlowHost', () => ({
  useAttendanceFlow: () => ({ open: mockAbrirFluxo }),
}));

let mockStore: ReturnType<typeof criarStore>;
jest.mock('react-redux', () => ({ useStore: () => mockStore }));

type Pessoa = { id: number; account_id: number; name?: string } | null;
const PESSOA: Pessoa = { id: 7, account_id: 1 };
const criarStore = () =>
  configureStore({
    reducer: {
      auth: (
        state: { user: Pessoa } = { user: PESSOA },
        action: { type: string; user?: Pessoa },
      ) => (action.type === 'test/user' ? { user: action.user ?? null } : state),
      settings: (state = { installationUrl: 'https://atendimento.arqos.online/' }) => state,
    },
  });
const trocarPara = (user: Pessoa) => {
  mockStore.dispatch({ type: 'test/user', user });
};

// Terça, 29/12/2026, 10h em São Paulo.
const MANHA = new Date('2026-12-29T13:00:00Z');
const PRAZO = { tipo: 'prazo', em: '2026-12-30T17:00:00Z' };
const LEMBRETE = { quando: '2026-12-31T12:00:00Z', nota: 'ligar' };
const ERRO = 'Não foi possível salvar o lembrete. Tente de novo.';
const MANTER = 'Manter lead';
const AMANHA = 'Amanhã às 9h';
const ESCOLHER = 'Escolher data';
const DEPOIS = 'depois do seu prazo';

const get = apiService.get as jest.Mock;
const post = apiService.post as jest.Mock;
const remove = apiService.delete as jest.Mock;
const abrirNoAndroid = DateTimePickerAndroid.open as jest.Mock;
const responder = (prazo: unknown = null, lembrete: unknown = null) =>
  get.mockResolvedValue({ data: { prazo, lembrete } });
const recusa = (data: unknown, status = 422) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });
const pendente = () => {
  let resolve!: (value: unknown) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise((aceita, recusaPedido) => {
    resolve = aceita;
    reject = recusaPedido;
  });
  return { promise, resolve, reject };
};

let tree: ReactTestRenderer;
let api: ReturnType<typeof useLembrete>;
let recarregar: jest.SpyInstance;
const Probe = () => {
  api = useLembrete();
  return null;
};

const folha = () => tree.root.findAllByType(Modal).find(({ props }) => props.visible);
const textoDe = (no: ReactTestInstance) =>
  no
    .findAllByType(Text)
    .map(({ props }) => [props.children].flat().join(''))
    .join(' ');
const tudo = () => textoDe(folha()!);
const botao = (texto: string) =>
  folha()!.find(no => no.props.text === texto && typeof no.type !== 'string').props;
const tocavel = (role: string, texto: string) =>
  folha()!.find(
    no =>
      no.props.accessibilityRole === role &&
      !!no.props.onPress &&
      typeof no.type !== 'string' &&
      textoDe(no).startsWith(texto),
  );
const opcoes = () =>
  folha()!
    .findAll(no => no.props.accessibilityRole === 'radio' && typeof no.type === 'string')
    .map(textoDe);
const nota = () => folha()!.findByType(TextInput).props;
const roda = () => folha()!.findAllByType(DateTimePicker)[0]?.props;

const modal = () => tree.root.findByType(Modal);
const pedirParaAbrir = (displayId = 42) => act(async () => api.open(displayId));
const apareceu = () => act(async () => modal().props.onShow());
const abrir = async (displayId = 42) => {
  await pedirParaAbrir(displayId);
  await apareceu();
};
const tocar = (role: string, texto: string) =>
  act(async () => tocavel(role, texto).props.onPress());
const escolher = (texto: string) => tocar('radio', texto);
const anotar = (texto: string) => act(async () => nota().onChangeText(texto));
const confirmar = () => act(async () => botao('Lembrar').onPress());
const cancelar = () => act(async () => botao('Cancelar').onPress());
const girar = (data: string) => act(async () => roda().onChange({ type: 'set' }, new Date(data)));

const montar = async () => {
  mockStore = criarStore();
  await act(async () => {
    tree = create(
      <LembreteProvider>
        <Probe />
      </LembreteProvider>,
    );
  });
};

// React Native loads its components on first use: on a cold cache that alone may take seconds.
beforeAll(async () => {
  responder();
  await montar();
  await abrir();
  await act(async () => tree.unmount());
}, 60_000);
beforeEach(async () => {
  jest.useFakeTimers({ now: MANHA });
  jest.clearAllMocks();
  get.mockReset();
  post.mockReset().mockResolvedValue({ data: '' });
  remove.mockReset().mockResolvedValue({ data: '' });
  recarregar = jest.spyOn(leadReload, 'reloadNow').mockResolvedValue();
  responder();
  await montar();
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('nada aparece nem é pedido até alguém abrir', () => {
  expect(folha()).toBeUndefined();
  expect(get).not.toHaveBeenCalled();
});

describe('ao abrir', () => {
  it('mostra o prazo e marca as opções que passam dele, sem as tirar', async () => {
    responder(PRAZO);
    await abrir();

    expect(get).toHaveBeenCalledWith(
      'conversations/42/lembrete',
      expect.objectContaining({ accountId: 1 }),
    );
    expect(tudo()).toContain('Você tem até quarta, 30/12, às 14h para falar com este cliente.');
    expect(tudo()).toContain(`O lembrete não muda essa data. Precisa de mais tempo? Use ${MANTER}`);
    expect(opcoes()).toEqual([
      'Hoje à tarde hoje, às 15h',
      'Amanhã às 9h quarta, 30/12, às 9h',
      `Em 3 dias sexta, 01/01, às 9h ${DEPOIS}`,
      'Escolher data',
    ]);
    await escolher('Em 3 dias');
    expect(botao('Lembrar').disabled).toBe(false);
  });

  it('com o prazo vencido, nada promete uma data, pela hora da resposta', async () => {
    get.mockImplementation(async () => {
      jest.setSystemTime(MANHA.getTime() + 90_000);
      return { data: { prazo: { tipo: 'prazo', em: '2026-12-29T13:01:30Z' } } };
    });
    await abrir();

    expect(tudo()).toContain('O prazo para falar com o lead venceu.');
    expect(tudo()).toContain('O lembrete não adia a cobrança. Precisa de mais tempo? Use');
    expect(tudo()).not.toContain('essa data');
    expect(opcoes()[0]).toBe(`Hoje à tarde hoje, às 15h ${DEPOIS}`);
  });

  it.each([
    ['sem prazo', () => responder()],
    ['com prazo de um tipo novo', () => responder({ ...PRAZO, tipo: 'tipo_novo' })],
    ['sem resposta do servidor', () => get.mockRejectedValue(new Error('Network Error'))],
    ['com um 422 sem código', () => get.mockRejectedValue(recusa({ error: 'x' }))],
    ['com falha do servidor', () => get.mockRejectedValue(recusa({ error: 'x', code: 'X' }, 500))],
  ])('%s, segue sem o quadro nem a linha do Manter lead', async (_, servidor) => {
    servidor();
    await abrir();
    expect(opcoes()).toHaveLength(4);
    expect(tudo()).not.toContain('prazo');
    expect(tudo()).not.toContain(MANTER);
    expect(showToast).not.toHaveBeenCalled();
  });

  it('visita marcada tem quadro, e não a linha do Manter lead', async () => {
    responder({ tipo: 'visita', em: '2027-01-02T13:00:00Z' });
    await abrir();
    expect(tudo()).toContain('Este lead tem visita marcada para sábado, 02/01, às 10h.');
    expect(tudo()).not.toContain(MANTER);
  });

  it.each([
    [
      { code: 'PRIMEIRO_CONTATO', error: 'Fale com o cliente primeiro.' },
      'Fale com o cliente primeiro.',
    ],
    [{ code: 'CODIGO_NOVO' }, 'Não foi possível executar a ação. Tente novamente.'],
  ])('recusado pelo servidor com %j, fecha e diz o motivo', async (data, message) => {
    get.mockRejectedValue(recusa(data));
    await abrir();
    expect(folha()).toBeUndefined();
    expect(showToast).toHaveBeenCalledWith({ message });
  });

  it('a resposta de uma abertura anterior não entra na seguinte', async () => {
    const tarde = pendente();
    get.mockReturnValueOnce(tarde.promise);
    await abrir(1);
    await cancelar();
    await abrir(2);
    await act(async () => tarde.resolve({ data: { prazo: PRAZO, lembrete: LEMBRETE } }));
    expect(tudo()).not.toContain('Você tem até');
    expect(nota().value).toBe('');
  });

  it('a recusa que chega com a folha já fechada não avisa nada', async () => {
    const tarde = pendente();
    get.mockReturnValueOnce(tarde.promise);
    await abrir();
    await cancelar();
    await act(async () => tarde.reject(recusa({ code: 'NAO_E_DONO', error: 'Só o corretor.' })));
    expect(showToast).not.toHaveBeenCalled();
  });

  it('a recusa que chega durante um envio deixa o envio responder', async () => {
    const consulta = pendente();
    const envio = pendente();
    get.mockReturnValueOnce(consulta.promise);
    post.mockReturnValue(envio.promise);
    await abrir();
    await escolher(AMANHA);
    await confirmar();
    await act(async () => consulta.reject(recusa({ code: 'NAO_E_DONO', error: 'Só o corretor.' })));
    expect(folha()).toBeDefined();
    await act(async () => envio.reject(recusa({ code: 'NAO_E_DONO', error: 'Só o corretor.' })));
    expect(tudo()).toContain('Só o corretor.');
    expect(showToast).not.toHaveBeenCalled();
  });

  it('começa sempre do zero', async () => {
    await abrir();
    await escolher(AMANHA);
    await anotar('mandar a tabela');
    await cancelar();
    expect(folha()).toBeUndefined();
    await abrir();
    expect(nota().value).toBe('');
    expect(botao('Lembrar').disabled).toBe(true);
  });
});

describe('ao lembrar', () => {
  it('grava a escolha com a anotação, avisa e recarrega a lista', async () => {
    await abrir();
    expect(botao('Lembrar').disabled).toBe(true);
    await escolher(AMANHA);
    await anotar(' mandar a tabela ');
    await confirmar();

    expect(post).toHaveBeenCalledWith(
      'conversations/42/lembrete',
      { quando: '2026-12-30T12:00:00.000Z', nota: 'mandar a tabela' },
      expect.objectContaining({ accountId: 1 }),
    );
    expect(folha()).toBeUndefined();
    expect(showToast).toHaveBeenCalledWith({ message: 'Lembrete marcado' });
    expect(recarregar).toHaveBeenCalledTimes(1);
  });

  it('não espera a lista para fechar', async () => {
    recarregar.mockReturnValue(new Promise(() => {}));
    await abrir();
    await escolher(AMANHA);
    await confirmar();
    expect(folha()).toBeUndefined();
    await abrir();
    expect(folha()).toBeDefined();
  });

  it('diz qual opção está escolhida', async () => {
    await abrir();
    await escolher(AMANHA);
    expect(tocavel('radio', AMANHA).props.accessibilityState.checked).toBe(true);
    expect(tocavel('radio', 'Em 3 dias').props.accessibilityState.checked).toBe(false);
  });

  it('a anotação vai até 300 caracteres', async () => {
    await abrir();
    expect(nota().maxLength).toBe(300);
  });

  it('enquanto envia, nada se aperta de novo nem fecha a folha', async () => {
    responder(PRAZO, LEMBRETE);
    const envio = pendente();
    post.mockReturnValue(envio.promise);
    await abrir();
    await escolher(AMANHA);
    await act(async () => {
      const { onPress } = botao('Lembrar');
      onPress();
      onPress();
    });

    expect(post).toHaveBeenCalledTimes(1);
    expect(botao('Lembrar').disabled).toBe(true);
    expect(tocavel('button', 'Remover lembrete').props.disabled).toBe(true);
    expect(tocavel('link', MANTER).props.disabled).toBe(true);
    await cancelar();
    await abrir(7);
    expect(get).toHaveBeenCalledTimes(1);
    expect(folha()).toBeDefined();

    await act(async () => envio.resolve({ data: '' }));
    expect(folha()).toBeUndefined();
  });

  it.each([
    [new Error('Network Error'), ERRO],
    [recusa({ error: 'Internal Server Error' }, 500), ERRO],
    [recusa({ code: 'CODIGO_NOVO' }), ERRO],
    [
      recusa({ code: 'DATA_INVALIDA', error: 'Escolha uma data no futuro, em até 90 dias.' }),
      'Escolha uma data no futuro, em até 90 dias.',
    ],
  ])('com erro (%s), diz e segue aberta com o que foi preenchido', async (erro, frase) => {
    post.mockRejectedValue(erro);
    await abrir();
    await escolher(AMANHA);
    await anotar('mandar a tabela');
    await confirmar();

    expect(tudo()).toContain(frase);
    // Ao lado dos botões, e não no corpo que rola: lá poderia ficar fora da vista.
    expect(textoDe(folha()!.findByType(ScrollView))).not.toContain(frase);
    expect(nota().value).toBe('mandar a tabela');
    expect(botao('Lembrar').disabled).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
    expect(recarregar).not.toHaveBeenCalled();

    await escolher('Em 3 dias');
    expect(tudo()).not.toContain(frase);
  });
});

describe('com lembrete marcado', () => {
  it('mostra a data e a anotação, e remove', async () => {
    responder(null, LEMBRETE);
    await abrir();
    expect(tudo()).toContain('Lembrete marcado para quinta, 31/12, às 9h.');
    expect(nota().value).toBe('ligar');

    await tocar('button', 'Remover lembrete');
    expect(remove).toHaveBeenCalledWith(
      'conversations/42/lembrete',
      expect.objectContaining({ accountId: 1 }),
    );
    expect(folha()).toBeUndefined();
    expect(showToast).toHaveBeenCalledWith({ message: 'Lembrete removido' });
    expect(recarregar).toHaveBeenCalledTimes(1);
  });

  it('a anotação já digitada não é trocada pela do servidor', async () => {
    const resposta = pendente();
    get.mockReturnValue(resposta.promise);
    await abrir();
    await anotar('mandar a tabela');
    await act(async () => resposta.resolve({ data: { prazo: null, lembrete: LEMBRETE } }));
    expect(nota().value).toBe('mandar a tabela');
  });
});

describe('a data livre no iOS', () => {
  it('é a que a roda mostra, no horário de São Paulo, no futuro e até 90 dias', async () => {
    responder(PRAZO);
    await abrir();
    expect(roda()).toBeUndefined();
    await escolher(ESCOLHER);

    expect(roda()).toMatchObject({
      mode: 'datetime',
      display: 'spinner',
      timeZoneName: 'Etc/GMT+3',
      value: new Date('2026-12-30T12:00:00Z'),
      minimumDate: MANHA,
      maximumDate: new Date('2027-03-30T02:59:00Z'),
    });
    expect(opcoes()[3]).toBe('Escolher data quarta, 30/12, às 9h');

    await girar('2026-12-29T12:59:00Z');
    expect(botao('Lembrar').disabled).toBe(true);
    await girar('2027-03-30T12:00:00Z');
    expect(botao('Lembrar').disabled).toBe(true);
    await girar('2027-01-05T12:30:20Z');
    expect(opcoes()[3]).toBe(`Escolher data terça, 05/01, às 9h30 ${DEPOIS}`);
    await confirmar();
    expect(post.mock.calls[0][1].quando).toBe('2027-01-05T12:30:00.000Z');
  });

  it('o aviso de que a roda parou não muda a data', async () => {
    await abrir();
    await escolher(ESCOLHER);
    await act(async () => roda().onChange({ type: 'dismissed' }, new Date('2027-01-09T12:00:00Z')));
    expect(opcoes()[3]).toBe('Escolher data quarta, 30/12, às 9h');
  });
});

describe('a data livre no Android', () => {
  const escolheu = (data?: string) =>
    act(async () =>
      abrirNoAndroid.mock.lastCall[0].onChange(
        { type: data ? 'set' : 'dismissed' },
        new Date(data ?? MANHA),
      ),
    );

  beforeEach(() => jest.replaceProperty(Platform, 'OS', 'android'));

  it('pede o dia e depois a hora, no horário de São Paulo', async () => {
    await abrir();
    await escolher(ESCOLHER);
    expect(roda()).toBeUndefined();
    expect(abrirNoAndroid.mock.lastCall[0]).toMatchObject({
      mode: 'date',
      display: 'spinner',
      timeZoneName: 'Etc/GMT+3',
      value: new Date('2026-12-30T12:00:00Z'),
      minimumDate: MANHA,
      maximumDate: new Date('2027-03-30T02:59:00Z'),
    });

    await escolheu('2027-01-05T12:00:00Z');
    expect(abrirNoAndroid.mock.lastCall[0]).toMatchObject({
      mode: 'time',
      display: 'spinner',
      is24Hour: true,
      timeZoneName: 'Etc/GMT+3',
      value: new Date('2027-01-05T12:00:00Z'),
    });
    expect(botao('Lembrar').disabled).toBe(true);

    await escolheu('2027-01-05T17:30:00Z');
    expect(opcoes()[3]).toBe('Escolher data terça, 05/01, às 14h30');
    await confirmar();
    expect(post.mock.calls[0][1].quando).toBe('2027-01-05T17:30:00.000Z');
  });

  it('uma hora de hoje que já passou não se confirma', async () => {
    await abrir();
    await escolher(ESCOLHER);
    await escolheu('2026-12-29T12:00:00Z');
    await escolheu('2026-12-29T12:30:00Z');
    expect(opcoes()[3]).toBe('Escolher data hoje, às 9h30');
    expect(botao('Lembrar').disabled).toBe(true);
  });

  it('desistir do dia ou da hora deixa a escolha como estava', async () => {
    await abrir();
    await escolher(AMANHA);
    await escolher(ESCOLHER);
    await escolheu();
    expect(abrirNoAndroid).toHaveBeenCalledTimes(1);
    await escolher(ESCOLHER);
    await escolheu('2027-01-05T12:00:00Z');
    await escolheu();
    expect(tocavel('radio', AMANHA).props.accessibilityState.checked).toBe(true);
    expect(opcoes()[3]).toBe('Escolher data');
  });

  it('a folha que fecha sozinha leva o seletor, e a data dele não entra na próxima', async () => {
    const resposta = pendente();
    get.mockReturnValueOnce(resposta.promise);
    await abrir();
    await escolher(ESCOLHER);
    await act(async () => resposta.reject(recusa({ code: 'NAO_E_DONO', error: 'Só o corretor.' })));
    expect(DateTimePickerAndroid.dismiss).toHaveBeenCalledWith('date');
    expect(DateTimePickerAndroid.dismiss).toHaveBeenCalledWith('time');

    await abrir(7);
    await escolheu('2027-01-05T12:00:00Z');
    expect(abrirNoAndroid).toHaveBeenCalledTimes(1);
  });

  it('"Manter lead" fecha a folha e abre o fluxo do mesmo lead', async () => {
    responder(PRAZO);
    await abrir();
    await tocar('link', MANTER);
    expect(folha()).toBeUndefined();
    expect(mockAbrirFluxo).toHaveBeenCalledWith('adiar', { conversationId: 42 });
  });
});

describe('"Manter lead" no iOS', () => {
  const manter = async () => {
    responder(PRAZO);
    await abrir();
    await tocar('link', MANTER);
    expect(folha()).toBeUndefined();
    expect(mockAbrirFluxo).not.toHaveBeenCalled();
  };
  const fechou = () => act(async () => modal().props.onDismiss());

  it('só abre o fluxo depois de a folha terminar de fechar, e uma vez', async () => {
    await manter();
    await fechou();
    await act(async () => jest.advanceTimersByTime(5000));
    expect(mockAbrirFluxo).toHaveBeenCalledTimes(1);
    expect(mockAbrirFluxo).toHaveBeenCalledWith('adiar', { conversationId: 42 });
  });

  it('abre mesmo que o aviso de fechamento não venha', async () => {
    await manter();
    await act(async () => jest.advanceTimersByTime(1000));
    expect(mockAbrirFluxo).toHaveBeenCalledTimes(1);
  });

  it('abrir outro lembrete antes disso desiste do fluxo', async () => {
    await manter();
    await abrir(7);
    await act(async () => jest.advanceTimersByTime(5000));
    expect(mockAbrirFluxo).not.toHaveBeenCalled();
  });

  it('fechar de outro jeito não abre fluxo nenhum', async () => {
    responder(PRAZO);
    await abrir();
    await cancelar();
    await fechou();
    expect(mockAbrirFluxo).not.toHaveBeenCalled();
  });
});

describe('quando a conta ou a pessoa muda', () => {
  const MUDANCAS: [string, Pessoa][] = [
    ['outra conta', { id: 7, account_id: 2 }],
    ['outra pessoa', { id: 8, account_id: 1 }],
    ['a saída', null],
  ];

  it.each(MUDANCAS)('%s fecha a folha calada, sem pedido em curso', async (_, pessoa) => {
    responder(PRAZO, LEMBRETE);
    await abrir();
    await act(async () => trocarPara(pessoa));
    expect(folha()).toBeUndefined();
    expect(showToast).not.toHaveBeenCalled();
  });

  it.each(MUDANCAS)('%s: o toque que vem antes de a tela mudar não faz nada', async (_, pessoa) => {
    responder(PRAZO, LEMBRETE);
    await abrir();
    await escolher(AMANHA);
    const toques = [
      botao('Lembrar').onPress,
      tocavel('button', 'Remover lembrete').props.onPress,
      tocavel('link', MANTER).props.onPress,
    ];
    await act(async () => {
      trocarPara(pessoa);
      toques.forEach(tocou => tocou());
    });
    await act(async () => jest.advanceTimersByTime(5000));
    expect(post).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(mockAbrirFluxo).not.toHaveBeenCalled();
  });

  it('leva o seletor do Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await abrir();
    await escolher(ESCOLHER);
    await act(async () => trocarPara(null));
    expect(DateTimePickerAndroid.dismiss).toHaveBeenCalledWith('date');
    expect(DateTimePickerAndroid.dismiss).toHaveBeenCalledWith('time');
  });

  it('o perfil que se atualiza não a fecha', async () => {
    await abrir();
    await anotar('mandar a tabela');
    await act(async () => trocarPara({ ...PESSOA!, name: 'Outro nome' }));
    expect(nota().value).toBe('mandar a tabela');
  });

  it('desiste do "Manter lead" que esperava a folha fechar, mesmo se a conta voltar', async () => {
    responder(PRAZO);
    await abrir();
    await tocar('link', MANTER);
    await act(async () => trocarPara({ id: 7, account_id: 2 }));
    await act(async () => trocarPara(PESSOA));
    await act(async () => modal().props.onDismiss());
    await act(async () => jest.advanceTimersByTime(5000));
    expect(mockAbrirFluxo).not.toHaveBeenCalled();
  });

  it.each([
    ['aceito', (envio: ReturnType<typeof pendente>) => envio.resolve({ data: '' })],
    ['recusado', (envio: ReturnType<typeof pendente>) => envio.reject(new Error('sem rede'))],
  ])('o envio da conta anterior, %s, não mexe na folha da seguinte', async (_, responderEnvio) => {
    const envio = pendente();
    post.mockReturnValueOnce(envio.promise);
    await abrir();
    await escolher(AMANHA);
    await confirmar();
    await act(async () => trocarPara({ id: 7, account_id: 2 }));
    expect(folha()).toBeUndefined();

    await abrir(9);
    await act(async () => responderEnvio(envio));
    expect(folha()).toBeDefined();
    expect(tudo()).not.toContain(ERRO);
    expect(showToast).not.toHaveBeenCalled();
    expect(recarregar).not.toHaveBeenCalled();

    await escolher(AMANHA);
    await confirmar();
    expect(post).toHaveBeenLastCalledWith(
      'conversations/9/lembrete',
      expect.anything(),
      expect.objectContaining({ accountId: 2 }),
    );
  });

  it('a sessão que acaba no próprio pedido fecha a folha', async () => {
    get.mockImplementation(async () => {
      trocarPara(null);
      throw recusa({ errors: ['Entre de novo.'] }, 401);
    });
    await abrir();
    expect(folha()).toBeUndefined();
    expect(showToast).not.toHaveBeenCalled();
  });

  it('sem ninguém na conta, não abre', async () => {
    await act(async () => trocarPara(null));
    await pedirParaAbrir();
    expect(folha()).toBeUndefined();
    expect(get).not.toHaveBeenCalled();
  });
});

// O iOS recusa fechar um modal que ainda está aparecendo, e não tenta de novo.
describe('enquanto a folha aparece', () => {
  const recusar = () =>
    get.mockRejectedValue(recusa({ code: 'PRIMEIRO_CONTATO', error: 'Fale com o cliente.' }));

  it('no iOS, a recusa espera ela aparecer para a fechar', async () => {
    recusar();
    await pedirParaAbrir();
    expect(folha()).toBeDefined();
    await escolher(AMANHA);
    await confirmar();
    expect(post).not.toHaveBeenCalled();

    await apareceu();
    expect(folha()).toBeUndefined();
    expect(showToast).toHaveBeenCalledWith({ message: 'Fale com o cliente.' });
  });

  it('no iOS, a recusa que chega depois a fecha na hora', async () => {
    const consulta = pendente();
    get.mockReturnValue(consulta.promise);
    await abrir();
    await act(async () => consulta.reject(recusa({ code: 'NAO_E_DONO', error: 'Só o corretor.' })));
    expect(folha()).toBeUndefined();
  });

  it('no iOS, a saída também espera', async () => {
    await pedirParaAbrir();
    await act(async () => trocarPara(null));
    expect(folha()).toBeDefined();
    await apareceu();
    expect(folha()).toBeUndefined();
  });

  // Asked to close while iOS still presents it, a slow sheet would stay over the app.
  it('no iOS, espera 3 s pela que demora a aparecer, e não para sempre', async () => {
    recusar();
    await pedirParaAbrir();
    await act(async () => jest.advanceTimersByTime(2999));
    expect(folha()).toBeDefined();
    await act(async () => jest.advanceTimersByTime(1));
    expect(folha()).toBeUndefined();
  });

  it('no Android, fecha na hora', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    recusar();
    await pedirParaAbrir();
    expect(folha()).toBeUndefined();
  });

  it('um segundo toque não a abre de novo', async () => {
    await pedirParaAbrir();
    const primeiro = modal();
    await pedirParaAbrir();
    expect(modal()).toBe(primeiro);
    await apareceu();
    await act(async () => jest.advanceTimersByTime(5000));
    await pedirParaAbrir(7);
    expect(modal()).toBe(primeiro);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('no iOS, a folha já recusada não dá lugar a outra enquanto aparece', async () => {
    recusar();
    await pedirParaAbrir();
    const primeiro = modal();
    responder();
    await pedirParaAbrir(7);
    expect(modal()).toBe(primeiro);
    expect(get).toHaveBeenCalledTimes(1);

    await apareceu();
    expect(folha()).toBeUndefined();
    await abrir(7);
    expect(folha()).toBeDefined();
    expect(modal()).not.toBe(primeiro);
    expect(get).toHaveBeenLastCalledWith('conversations/7/lembrete', expect.anything());
  });

  it.each([
    ['aberta', () => responder()],
    ['já recusada pelo servidor', recusar],
  ])('no iOS, a que não aparece em 3 s, %s, dá lugar a outra', async (_, servidor) => {
    servidor();
    await pedirParaAbrir();
    const primeiro = modal();
    responder();
    await act(async () => jest.advanceTimersByTime(2999));
    await pedirParaAbrir(7);
    expect(modal()).toBe(primeiro);

    await act(async () => jest.advanceTimersByTime(1));
    await abrir(7);
    expect(modal()).not.toBe(primeiro);
    expect(get).toHaveBeenLastCalledWith('conversations/7/lembrete', expect.anything());
    expect(folha()).toBeDefined();
  });

  it('no iOS, o relógio atrasado depois de abrir não prende a folha que não apareceu', async () => {
    await pedirParaAbrir();
    const primeiro = modal();
    jest.setSystemTime(MANHA.getTime() - 3600_000);
    await abrir(7);
    expect(modal()).not.toBe(primeiro);
    expect(get).toHaveBeenLastCalledWith('conversations/7/lembrete', expect.anything());
  });

  it('no iOS, o aviso atrasado do modal anterior não vale para o seguinte', async () => {
    await pedirParaAbrir();
    const { onShow } = modal().props;
    await act(async () => jest.advanceTimersByTime(3000));
    recusar();
    await pedirParaAbrir(7);
    await act(async () => onShow());
    expect(folha()).toBeDefined();
    await apareceu();
    expect(folha()).toBeUndefined();
  });

  it('no Android, a recusada dá lugar a outra na hora', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    recusar();
    await pedirParaAbrir();
    responder();
    await pedirParaAbrir(7);
    expect(folha()).toBeDefined();
    expect(get).toHaveBeenLastCalledWith('conversations/7/lembrete', expect.anything());
  });

  it('cada abertura tem um modal novo, e fechar não o troca', async () => {
    await abrir();
    const primeiro = modal();
    await cancelar();
    expect(modal()).toBe(primeiro);
    await abrir();
    expect(modal()).not.toBe(primeiro);
  });
});
