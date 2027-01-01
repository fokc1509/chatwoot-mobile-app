import { RTCPeerConnection } from 'react-native-webrtc';

import { webrtcEngine } from '../webrtcEngine';

jest.mock('react-native-incall-manager', () => ({
  default: { setForceSpeakerphoneOn: jest.fn(), start: jest.fn(), stop: jest.fn() },
}));

test('gives the report of the current session only', async () => {
  const report = new Map([['P1', { type: 'candidate-pair' }]]);
  const prototype = RTCPeerConnection.prototype as unknown as { getStats: unknown };
  const original = prototype.getStats;
  prototype.getStats = async () => report;
  try {
    await expect(webrtcEngine.rawStats()).resolves.toBeNull();
    await webrtcEngine.createAnswer('v=0 offer');
    await expect(webrtcEngine.rawStats()).resolves.toBe(report);
    await webrtcEngine.hangup();
    await expect(webrtcEngine.rawStats()).resolves.toBeNull();
  } finally {
    prototype.getStats = original;
  }
});
