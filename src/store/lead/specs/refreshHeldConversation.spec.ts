import { combineReducers, configureStore } from '@reduxjs/toolkit';

import { apiService } from '@/services/APIService';
import authReducer from '@/store/auth/authSlice';
import conversationReducer, {
  addConversation,
  clearAllConversations,
} from '@/store/conversation/conversationSlice';
import { transformConversation } from '@/utils/camelCaseKeys';

import { fetchLeads } from '../leadActions';
import leadReducer from '../leadSlice';
import { refreshHeldConversation } from '../refreshHeldConversation';

jest.mock('@/services/APIService', () => ({ apiService: { get: jest.fn() } }));
const get = apiService.get as jest.Mock;

const reducer = combineReducers({
  auth: authReducer,
  leads: leadReducer,
  conversations: conversationReducer,
});
const criarStore = () => {
  const inicial = reducer(undefined, { type: 'init' });
  return configureStore({
    reducer,
    preloadedState: {
      ...inicial,
      auth: { ...inicial.auth, user: { id: 7, account_id: 1 } },
    } as unknown as ReturnType<typeof reducer>,
  });
};
let store: ReturnType<typeof criarStore>;

const conversa = (extra: object = {}) => ({
  id: 20,
  inbox_id: 5,
  status: 'open',
  meta: {},
  messages: [{ id: 1, created_at: 10 }],
  ...extra,
});
const guardarCopia = () =>
  store.dispatch(addConversation(transformConversation(conversa() as never)));
const listar = (accountId: number, pode_abrir: boolean) => {
  store.dispatch({ type: fetchLeads.pending.type, meta: { accountId } });
  const leads = [{ display_id: 20, pode_abrir }];
  store.dispatch({
    type: fetchLeads.fulfilled.type,
    payload: { leads, vendidos: [], geradoEm: 'agora' },
  });
};
const atualizar = () => store.dispatch(refreshHeldConversation(20) as never) as Promise<unknown>;
const naLoja = () => store.getState().conversations.entities[20];

beforeEach(() => {
  store = criarStore();
  get.mockReset().mockResolvedValue({
    data: conversa({ status: 'resolved', messages: [{ id: 9, created_at: 90 }] }),
  });
});

it('atualiza a cópia, sem o aviso geral de erro e sem mexer nas mensagens', async () => {
  guardarCopia();
  await atualizar();
  expect(get.mock.calls).toEqual([['conversations/20', { skipGlobalErrorHandler: true }]]);
  expect(naLoja()?.status).toBe('resolved');
  expect(naLoja()?.messages.map(({ id }) => id)).toEqual([1]);
});

it('sem cópia, não pede', async () => {
  await atualizar();
  expect(get).not.toHaveBeenCalled();
});

it('não pede a do lead que está com a IA', async () => {
  guardarCopia();
  listar(1, false);
  await atualizar();
  expect(get).not.toHaveBeenCalled();

  listar(1, true);
  await atualizar();
  expect(get).toHaveBeenCalledTimes(1);
});

it('a lista de outra conta nada diz desta conversa', async () => {
  guardarCopia();
  listar(2, false);
  await atualizar();
  expect(get).toHaveBeenCalledTimes(1);
});

it('a falha deixa a cópia como está', async () => {
  guardarCopia();
  get.mockRejectedValue(new Error('offline'));
  await atualizar();
  expect(naLoja()?.status).toBe('open');
});

it('a resposta não traz de volta a conversa que saiu da memória', async () => {
  guardarCopia();
  const pedido = atualizar();
  store.dispatch(clearAllConversations());
  await pedido;
  expect(naLoja()).toBeUndefined();
});
