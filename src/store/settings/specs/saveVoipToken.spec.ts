import { settingsActions } from '../settingsActions';
import { SettingsService } from '../settingsService';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('react-native-permissions', () => jest.requireActual('react-native-permissions/mock'));
jest.mock('@react-native-firebase/messaging', () => jest.fn());
jest.mock('react-native-device-info', () => ({
  getSystemName: () => 'iOS',
  getUniqueId: async () => 'device-1',
}));
jest.mock('@/i18n', () => ({ t: (key: string) => key }));
jest.mock('@/utils/toastUtils', () => ({ showToast: jest.fn() }));
jest.mock('@/utils/appIdentity', () => ({
  getAppIdentity: () => ({ appId: 'br.com.arqos.atendimento.dev' }),
}));
jest.mock('@/services/voice/chatwootCalls', () => ({
  getVoipToken: () => 'voip-token',
  isSystemCallUiAvailable: () => true,
}));
jest.mock('../settingsService', () => ({ SettingsService: { saveVoipToken: jest.fn() } }));

it('tells the server which app the VoIP token belongs to', async () => {
  await settingsActions.saveVoipToken()(jest.fn(), () => ({}), undefined);

  expect(SettingsService.saveVoipToken).toHaveBeenCalledWith({
    subscription_type: 'apns_voip',
    subscription_attributes: {
      devicePlatform: 'iOS',
      push_token: 'voip-token',
      // The development and production apps share the phone's id.
      device_id: 'br.com.arqos.atendimento.dev:device-1',
      app_id: 'br.com.arqos.atendimento.dev',
    },
  });
});
