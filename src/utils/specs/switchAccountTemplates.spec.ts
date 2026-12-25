import { combineReducers, configureStore } from '@reduxjs/toolkit';

import callReducer from '@/store/call/callSlice';
import { metaTemplateActions } from '@/store/meta-template/metaTemplateActions';
import metaTemplateReducer from '@/store/meta-template/metaTemplateSlice';
import type { MetaTemplate } from '@/store/meta-template/metaTemplateTypes';
import { setStore } from '@/store/storeAccessor';

import { switchAccount } from '../accountUtils';

jest.mock('../toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/store/auth/authActions', () => ({
  authActions: { setActiveAccount: jest.fn(() => ({ type: 'auth/setActiveAccount' })) },
}));

describe('switchAccount and the Arqos templates', () => {
  it('drops the templates, access and developments of the account being left', () => {
    const store = configureStore({
      reducer: combineReducers({
        calls: callReducer,
        metaTemplates: metaTemplateReducer,
        auth: (state = { user: { id: 1, account_id: 1, accounts: [] } }) => state,
      }),
    });
    setStore(store);
    const { fetchTemplates, fetchEmpreendimentos } = metaTemplateActions;
    const templates = [{ id: 9, name: 'boas_vindas' } as MetaTemplate];
    store.dispatch(fetchTemplates.fulfilled({ inboxId: 5, templates }, 'r1', 5));
    store.dispatch(fetchEmpreendimentos.fulfilled(['Alameda'], 'r2'));
    expect(store.getState().metaTemplates.byInbox[5].templates).toHaveLength(1);

    switchAccount(store.dispatch, 2);

    expect(store.getState().metaTemplates).toEqual({ byInbox: {}, empreendimentos: [] });
  });
});
