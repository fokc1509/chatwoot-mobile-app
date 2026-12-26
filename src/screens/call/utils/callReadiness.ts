import { Platform } from 'react-native';
import { PERMISSIONS, requestMultiple } from 'react-native-permissions';

import { store } from '@/store';
import { selectHasArqosCalling } from '@/store/call/arqosCallSelectors';
import { probeConverters } from '@/store/call/arqosConverter';
import { selectAllInboxes } from '@/store/inbox/inboxSelectors';
import { isVoiceCallEnabled } from '@/utils/inboxUtils';

const callPermissions = () => {
  if (Platform.OS === 'ios') return [PERMISSIONS.IOS.MICROPHONE];
  if (Number(Platform.Version) >= 31) {
    return [PERMISSIONS.ANDROID.RECORD_AUDIO, PERMISSIONS.ANDROID.BLUETOOTH_CONNECT];
  }
  return [PERMISSIONS.ANDROID.RECORD_AUDIO];
};

export const runCallReadiness = async () => {
  await probeConverters(store);
  const state = store.getState();
  const inboxes = selectAllInboxes(state);
  if (!inboxes.some(isVoiceCallEnabled) && !selectHasArqosCalling(state)) return;

  await requestMultiple(callPermissions());
};
