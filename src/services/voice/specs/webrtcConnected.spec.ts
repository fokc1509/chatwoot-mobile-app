import { RTCPeerConnection } from 'react-native-webrtc';

import { setWebrtcConnectedHandler, webrtcEngine } from '../webrtcEngine';

jest.mock('react-native-incall-manager', () => ({
  default: { setForceSpeakerphoneOn: jest.fn(), start: jest.fn(), stop: jest.fn() },
}));

type Connection = { connectionState: string; onconnectionstatechange: () => void };

const open = async () => {
  const addTrack = jest.spyOn(RTCPeerConnection.prototype, 'addTrack');
  await webrtcEngine.createAnswer('v=0 offer');
  const pc = addTrack.mock.contexts[0] as unknown as Connection;
  addTrack.mockRestore();
  return (state: string) => {
    pc.connectionState = state;
    pc.onconnectionstatechange();
  };
};

afterEach(async () => {
  setWebrtcConnectedHandler(null);
  await webrtcEngine.hangup();
});

test('tells once per session that the audio connected', async () => {
  const connected = jest.fn();
  setWebrtcConnectedHandler(connected);
  const first = await open();
  first('connecting');
  expect(connected).not.toHaveBeenCalled();
  first('connected');
  first('disconnected');
  first('connected');
  expect(connected).toHaveBeenCalledTimes(1);

  const second = await open();
  second('connected');
  expect(connected).toHaveBeenCalledTimes(2);
});

test('knows when the audio of the current session failed', async () => {
  const change = await open();
  change('connected');
  expect(webrtcEngine.hasConnectionFailed()).toBe(false);
  change('failed');
  expect(webrtcEngine.hasConnectionFailed()).toBe(true);
  await webrtcEngine.hangup();
  expect(webrtcEngine.hasConnectionFailed()).toBe(false);
});

test('says nothing for a session that already ended', async () => {
  const connected = jest.fn();
  setWebrtcConnectedHandler(connected);
  const change = await open();
  await webrtcEngine.hangup();
  change('connected');
  expect(connected).not.toHaveBeenCalled();
});
