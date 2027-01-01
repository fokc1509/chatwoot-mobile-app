import React from 'react';
import { create, act, type ReactTestRenderer } from 'react-test-renderer';

import { AppTabs } from '../AppTabs';

// Which component answers for each route name. The screens themselves have their own specs.
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({ Navigator: 'Navigator', Screen: 'Screen' }),
}));
function mockVazio(nome: string) {
  return { __esModule: true, default: nome };
}
jest.mock('@/hooks', () => ({ useAppSelector: () => true }));
jest.mock('@/utils', () => ({ IOS_DESIGN: true }));
jest.mock('../../stack', () => ({ AuthStack: 'AuthStack' }));
jest.mock('../../ConversationRoute', () => ({ ConversationRoute: 'ConversationRoute' }));
jest.mock('@/screens/chat-screen/ChatScreen', () => mockVazio('ChatScreen'));
jest.mock('@/screens/chat-screen/ComposeScreen', () => mockVazio('x'));
jest.mock('@/screens/chat-screen/MacrosScreen', () => mockVazio('x'));
jest.mock('@/screens/chat-screen/ConversationActionsScreen', () => mockVazio('x'));
jest.mock('@/screens/conversations/BulkPickerScreen', () => mockVazio('x'));
jest.mock('@/screens/contact-details/ContactDetailsScreen', () => mockVazio('x'));
jest.mock('@/screens/dashboard/DashboardScreen', () => mockVazio('x'));
jest.mock('@/screens/email-message/EmailMessageScreen', () => mockVazio('x'));
jest.mock('@/screens/search/SearchScreen', () => mockVazio('x'));
jest.mock('@/screens/meta-templates/MetaTemplatePickerScreen', () => mockVazio('x'));
jest.mock('@/screens/meta-templates/MetaTemplateFillScreen', () => mockVazio('x'));
jest.mock('@/screens/resolve-attributes/ResolveAttributesScreen', () => mockVazio('x'));
jest.mock('../SideColumnDivider', () => ({ SideColumnDivider: () => null }));
jest.mock('../ArqosInterfaceHost', () => ({ ArqosInterfaceHost: () => null }));
jest.mock('../LayoutChangeCover', () => ({ LayoutChangeCover: () => null }));
jest.mock('@/components-next/toast', () => ({ GlassToastHost: () => null }));
jest.mock('@/screens/call', () => ({ CallChoiceHost: () => null, InAppCallScreen: () => null }));
jest.mock('../Tabs', () => ({ Tabs: 'Tabs' }));

let tree: ReactTestRenderer;
const rota = (elemento: React.ReactElement) => {
  act(() => {
    tree = create(elemento);
  });
  return tree.root.findAll(({ props }) => props.name === 'ChatScreen')[0].props;
};
afterEach(() => act(() => tree.unmount()));

describe('rota ChatScreen', () => {
  it('é a que decide entre lead e conversa, com a mesma animação', () => {
    const { component, options } = rota(<AppTabs />);
    expect(component).toBe('ConversationRoute');
    expect(options({ route: { params: {} } })).toEqual({ animation: 'slide_from_right' });
    expect(options({ route: { params: { instant: true } } })).toEqual({ animation: 'none' });
  });
});
