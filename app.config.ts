// Expo transpiles only this file; this hook lets Node require the TypeScript module below.
// sucrase ships with @expo/config, which is always installed alongside expo.
import 'sucrase/register/ts';
import { ConfigContext, ExpoConfig } from 'expo/config';

import { getAppVariant } from './appVariant';

// Projeto EAS: preencher após `eas init` (não é segredo). O eas-cli avalia esta config sem ler o
// `.env`, por isso os valores ficam aqui; as variáveis de ambiente só servem para sobrescrever.
const EAS_PROJECT_ID = '56e0eb7b-8c25-45c1-9508-51bc1e51082d';
const EAS_OWNER = 'arqostis-team';

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = getAppVariant(process.env.APP_VARIANT);

  return {
    name: variant.appName,
    slug: 'arqos-atendimento',
    version: '4.11.7',
    orientation: 'portrait',
    icon: variant.isDev ? './assets/icon-dev.png' : './assets/icon.png',
    userInterfaceStyle: 'automatic',
    scheme: variant.scheme,
    ios: {
      supportsTablet: true,
      bundleIdentifier: variant.appId,
      infoPlist: {
        NSCameraUsageDescription: 'O app usa a câmera para enviar fotos e vídeos nas conversas.',
        NSPhotoLibraryUsageDescription:
          'O app acessa a galeria de fotos para enviar imagens nas conversas.',
        NSMicrophoneUsageDescription:
          'O app usa o microfone para ligações de voz e para gravar mensagens de áudio.',
        NSAppleMusicUsageDescription:
          'O app não usa o Apple Music, mas uma API do sistema pode exigir esta permissão.',
        UIBackgroundModes: ['fetch', 'remote-notification', 'audio', 'voip'],
        ITSAppUsesNonExemptEncryption: false,
      },
      // Please use the relative path to the google-services.json file
      googleServicesFile: process.env.EXPO_PUBLIC_IOS_GOOGLE_SERVICES_FILE,
      entitlements: { 'aps-environment': 'production' },
    },
    android: {
      adaptiveIcon: {
        foregroundImage: variant.isDev
          ? './assets/adaptive-icon-dev.png'
          : './assets/adaptive-icon.png',
        backgroundColor: '#E9E4DE',
      },
      package: variant.appId,
      permissions: [
        'android.permission.CAMERA',
        'android.permission.RECORD_AUDIO',
        'android.permission.POST_NOTIFICATIONS',
        'android.permission.USE_FULL_SCREEN_INTENT',
        'android.permission.FOREGROUND_SERVICE',
        'android.permission.FOREGROUND_SERVICE_MICROPHONE',
        'android.permission.MANAGE_OWN_CALLS',
      ],
      // Please use the relative path to the google-services.json file
      googleServicesFile: process.env.EXPO_PUBLIC_ANDROID_GOOGLE_SERVICES_FILE,
      intentFilters: [
        {
          action: 'VIEW',
          data: [
            {
              scheme: variant.scheme,
            },
          ],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
    },
    extra: {
      eas: {
        projectId: process.env.EXPO_PUBLIC_PROJECT_ID || EAS_PROJECT_ID || undefined,
        storybookEnabled: process.env.EXPO_STORYBOOK_ENABLED,
      },
      appVariant: variant,
    },
    owner: process.env.EXPO_OWNER || EAS_OWNER || undefined,
    plugins: [
      'expo-font',
      'expo-image',
      'expo-status-bar',
      [
        'expo-splash-screen',
        {
          image: './assets/splash.png',
          resizeMode: 'contain',
          backgroundColor: '#E9E4DE',
          enableFullScreenImage_legacy: true,
        },
      ],
      [
        'react-native-permissions',
        {
          iosPermissions: ['Camera', 'PhotoLibrary', 'MediaLibrary', 'Notifications', 'Microphone'],
        },
      ],
      [
        '@sentry/react-native',
        {
          url: 'https://sentry.io/',
          project: process.env.EXPO_PUBLIC_SENTRY_PROJECT_NAME,
          organization: process.env.EXPO_PUBLIC_SENTRY_ORG_NAME,
        },
      ],
      'expo-web-browser',
      '@config-plugins/react-native-webrtc',
      '@react-native-community/datetimepicker',
      '@react-native-firebase/app',
      '@react-native-firebase/messaging',
      [
        'expo-build-properties',
        {
          // compileSdk/targetSdk 36 = Expo SDK 54 / RN 0.81 default (Android 16).
          // notifee (issue #808) needs compileSdk >= 35, satisfied by 36.
          android: {
            minSdkVersion: 24,
            compileSdkVersion: 36,
            targetSdkVersion: 36,
            enableProguardInReleaseBuilds: true,
          },
        },
      ],
      './with-ffmpeg-pod.js',
      './with-android-notification-channel.js',
      './with-notifee-maven-repo.js',
      './with-ios-modular-headers.js',
      './with-ios-scene-lifecycle.js',
    ],
  };
};
