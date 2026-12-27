import { callEngine } from '../callEngine';
import { getLastCallStats, noteReconnect, resetCallDebug } from '../callDebug';
import { webrtcEngine } from '../webrtcEngine';
import { twilioDisconnect } from '@/services/voice/chatwootCalls';

jest.mock('@/utils/appIdentity', () => ({ getAppIdentity: () => ({ isDev: true }) }));
jest.mock('../webrtcEngine', () => ({
  webrtcEngine: {
    createOffer: jest.fn(async () => 'v=0'),
    createAnswer: jest.fn(async () => 'v=0'),
    replaceConnection: jest.fn(async () => 'v=0'),
    hangup: jest.fn(() => Promise.resolve()),
    abandonOpening: jest.fn(),
    setSpeaker: jest.fn(() => Promise.resolve()),
  },
  ensureMicrophonePermission: jest.fn(() => Promise.resolve()),
}));

jest.mock('@/services/voice/chatwootCalls', () => ({
  isNativeCallsAvailable: jest.fn(() => true),
  hasNativeAudioRouting: jest.fn(() => false),
  setAudioRoute: jest.fn(),
  setSpeakerOn: jest.fn(),
  stopRingback: jest.fn(),
  twilioConnect: jest.fn(() => Promise.resolve()),
  twilioDisconnect: jest.fn(),
  twilioSetHold: jest.fn(),
  twilioSetMuted: jest.fn(),
}));

describe('callEngine.hangup', () => {
  beforeEach(() => jest.clearAllMocks());

  it('disconnects the Twilio leg for a Twilio call', async () => {
    await callEngine.hangup('twilio');

    expect(twilioDisconnect).toHaveBeenCalledTimes(1);
    expect(webrtcEngine.hangup).not.toHaveBeenCalled();
  });

  it('closes the WebRTC session for a WhatsApp call', async () => {
    await callEngine.hangup('whatsapp');

    expect(webrtcEngine.hangup).toHaveBeenCalledTimes(1);
    expect(twilioDisconnect).not.toHaveBeenCalled();
  });
});

describe('callEngine.hangup with a session', () => {
  beforeEach(() => jest.clearAllMocks());

  it('leaves a later call alone when the hangup was meant for an earlier one', async () => {
    const earlier = callEngine.session();
    await callEngine.twilio.connect('token', {});

    await callEngine.hangup('twilio', earlier);

    expect(twilioDisconnect).not.toHaveBeenCalled();
  });

  it('ends the media it was taken for', async () => {
    await callEngine.twilio.connect('token', {});
    const current = callEngine.session();

    await callEngine.hangup('twilio', current);

    expect(twilioDisconnect).toHaveBeenCalledTimes(1);
  });
});

describe('callEngine.routeRequests', () => {
  it('counts each route asked for through the app once', async () => {
    const before = callEngine.routeRequests();

    await callEngine.setSpeaker(true);
    expect(callEngine.routeRequests()).toBe(before + 1);

    await callEngine.setAudioRoute('speaker');
    expect(callEngine.routeRequests()).toBe(before + 2);

    await callEngine.setAudioRoute('earpiece');
    expect(callEngine.routeRequests()).toBe(before + 3);
  });
});

describe('callEngine.requestedRoute', () => {
  it('tells the last route asked for through the app, when, and on which connection', async () => {
    const connection = callEngine.connection();
    const before = Date.now();
    await callEngine.setSpeaker(true);
    expect(callEngine.requestedRoute()?.at).toBeGreaterThanOrEqual(before);
    expect(callEngine.requestedRoute()?.at).toBeLessThanOrEqual(Date.now());
    expect(callEngine.requestedRoute()).toEqual({
      route: 'speaker',
      connection,
      at: expect.any(Number),
    });

    await callEngine.setAudioRoute('bluetooth');
    expect(callEngine.requestedRoute()).toEqual({
      route: 'bluetooth',
      connection,
      at: expect.any(Number),
    });

    await callEngine.setAudioRoute('speaker');
    expect(callEngine.requestedRoute()).toEqual({
      route: 'speaker',
      connection,
      at: expect.any(Number),
    });

    await callEngine.setSpeaker(false);
    expect(callEngine.requestedRoute()).toEqual({
      route: 'earpiece',
      connection,
      at: expect.any(Number),
    });
  });
});

describe('callEngine.connection', () => {
  it('changes with a new session', async () => {
    const before = callEngine.connection();

    await callEngine.twilio.connect('token', {});

    expect(callEngine.connection()).not.toBe(before);
  });
});

describe('the reconnects of the diagnostics', () => {
  beforeEach(resetCallDebug);

  it('are kept by a replaced connection', async () => {
    await callEngine.whatsapp.createOffer([], { requireRelay: true });
    noteReconnect(1_800);
    await callEngine.whatsapp.replaceConnection([], { requireRelay: true });
    expect(getLastCallStats()).toEqual({ reconnectsMs: [1_800] });
    // The end of the call keeps them too, to be read afterwards.
    await callEngine.whatsapp.hangup();
    expect(getLastCallStats()).toEqual({ reconnectsMs: [1_800] });
  });

  it.each<[string, () => Promise<unknown>]>([
    ['placed', () => callEngine.whatsapp.createOffer()],
    ['received', () => callEngine.whatsapp.createAnswer('v=0')],
    ['Twilio', () => callEngine.twilio.connect('token', {})],
  ])('are forgotten by a new session: %s', async (_name, begin) => {
    noteReconnect(1_800);
    await begin();
    expect(getLastCallStats()).toBeNull();
  });
});
