import type { MediaStream, RTCPeerConnection } from 'react-native-webrtc';

import { callEngine } from '../callEngine';
import { RelayUnavailableError } from '../callErrors';
import { webrtcEngine } from '../webrtcEngine';

// Named here so that `requireMock` returns the module the engine requires.
jest.mock('react-native-webrtc');
jest.mock('react-native-incall-manager', () => ({
  default: { setForceSpeakerphoneOn: jest.fn(), start: jest.fn(), stop: jest.fn() },
}));

// A namespace import would be a copy, which the engine does not read.
const webrtc = jest.requireMock<typeof import('react-native-webrtc')>('react-native-webrtc');

const HOST = 'candidate:1 1 udp 2122260223 192.0.2.1 5000 typ host';
const SRFLX = 'candidate:2 1 udp 1686052607 198.51.100.1 5000 typ srflx';
const RELAY = 'candidate:3 1 udp 41885439 203.0.113.1 5000 typ relay';
const SERVERS = [{ urls: 'turn:turn.example.com:3478', username: 'user', credential: 'secret' }];
const RELAY_ONLY = { requireRelay: true } as const;

// As in the library, the local description holds a candidate before its event fires.
class FakeConnection {
  iceGatheringState = 'gathering';
  connectionState = 'new';
  localDescription: { type: string; sdp: string } | null = null;
  onicecandidate: ((event: unknown) => void) | null = null;
  onicegatheringstatechange: (() => void) | null = null;
  addTrack = jest.fn();
  close = jest.fn();
  createOffer = jest.fn(async () => ({ type: 'offer', sdp: 'v=0' }));
  setLocalDescription = jest.fn(async (description: { type: string; sdp: string }) => {
    this.localDescription = description;
  });

  gather(candidate: string) {
    this.localDescription = {
      type: 'offer',
      sdp: `${this.localDescription?.sdp}\r\na=${candidate}`,
    };
    this.onicecandidate?.({ candidate: { candidate } });
  }

  complete() {
    this.iceGatheringState = 'complete';
    this.onicecandidate?.({ candidate: null });
    this.onicegatheringstatechange?.();
  }
}

let connections: FakeConnection[];
let construct: jest.SpyInstance;
let getUserMedia: jest.SpyInstance;
const track = { enabled: true, stop: jest.fn() };

const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

const start = async (...args: Parameters<typeof webrtcEngine.createOffer>) => {
  const settled = jest.fn();
  webrtcEngine.createOffer(...args).then(
    sdp => settled({ sdp }),
    error => settled({ error }),
  );
  await advance(0);
  return { settled, pc: connections[connections.length - 1] };
};

const expectRelayUnavailable = (settled: jest.Mock) => {
  expect(settled).toHaveBeenCalledTimes(1);
  expect(settled.mock.calls[0][0].error).toBeInstanceOf(RelayUnavailableError);
};

beforeEach(() => {
  jest.useFakeTimers();
  connections = [];
  track.stop.mockClear();
  // Already a mock, so restoring it keeps its calls.
  jest.mocked(webrtc.mediaDevices.getUserMedia).mockClear();
  construct = jest.spyOn(webrtc, 'RTCPeerConnection').mockImplementation(() => {
    const pc = new FakeConnection();
    connections.push(pc);
    return pc as unknown as RTCPeerConnection;
  });
  getUserMedia = jest.spyOn(webrtc.mediaDevices, 'getUserMedia').mockImplementation(
    async () =>
      ({
        getTracks: () => [track],
        getAudioTracks: () => [track],
      }) as unknown as MediaStream,
  );
});

afterEach(async () => {
  await webrtcEngine.hangup();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('an offer that requires a relay', () => {
  it('waits past the early window for a relay candidate', async () => {
    const { settled, pc } = await start(SERVERS, RELAY_ONLY);
    await advance(200);
    pc.gather(SRFLX);
    await advance(2_799);
    expect(settled).not.toHaveBeenCalled();
    await advance(1);
    pc.gather(RELAY);
    await advance(0);
    expect(settled).toHaveBeenCalledWith({ sdp: expect.stringContaining('typ relay') });
    expect(pc.close).not.toHaveBeenCalled();
  });

  it('keeps gathering until the early window ends when the relay comes first', async () => {
    const { settled, pc } = await start(SERVERS, RELAY_ONLY);
    await advance(200);
    pc.gather(RELAY);
    await advance(1_299);
    expect(settled).not.toHaveBeenCalled();
    await advance(1);
    expect(settled).toHaveBeenCalledWith({ sdp: expect.stringContaining('typ relay') });
  });

  it('counts a relay candidate gathered before the wait began', async () => {
    construct.mockImplementationOnce(() => {
      const pc = new FakeConnection();
      pc.setLocalDescription.mockImplementationOnce(async description => {
        pc.localDescription = description;
        pc.gather(RELAY);
      });
      connections.push(pc);
      return pc as unknown as RTCPeerConnection;
    });
    const { settled } = await start(SERVERS, RELAY_ONLY);
    await advance(1_500);
    expect(settled).toHaveBeenCalledWith({ sdp: expect.stringContaining('typ relay') });
  });

  it('gives up at the cap and releases the session when only srflx came', async () => {
    const { settled, pc } = await start(SERVERS, RELAY_ONLY);
    await advance(200);
    pc.gather(SRFLX);
    await advance(5_799);
    expect(settled).not.toHaveBeenCalled();
    await advance(1);
    expectRelayUnavailable(settled);
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(pc.close).toHaveBeenCalledTimes(1);
  });

  it('gives up at once when gathering completes without a relay', async () => {
    const { settled, pc } = await start(SERVERS, RELAY_ONLY);
    pc.gather(HOST);
    pc.complete();
    await advance(0);
    expectRelayUnavailable(settled);
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(pc.close).toHaveBeenCalledTimes(1);
  });

  it('resolves at once when gathering completes with a relay', async () => {
    const { settled, pc } = await start(SERVERS, RELAY_ONLY);
    pc.gather(RELAY);
    pc.complete();
    await advance(0);
    expect(settled).toHaveBeenCalledWith({ sdp: expect.stringContaining('typ relay') });
  });

  it('sends no offer for a call hung up while gathering', async () => {
    const { settled, pc } = await start(SERVERS, RELAY_ONLY);
    await advance(200);
    pc.gather(RELAY);
    await webrtcEngine.hangup();
    await advance(1_300);
    expect(settled).toHaveBeenCalledTimes(1);
    expect(settled).toHaveBeenCalledWith({ error: new Error('Superseded by a newer call') });
    expect(pc.close).toHaveBeenCalledTimes(1);
  });

  it('leaves a newer session open when an older offer is rejected late', async () => {
    const older = await start(SERVERS, RELAY_ONLY);
    await advance(1_000);
    const newer = await start(SERVERS, RELAY_ONLY);
    expect(older.pc.close).toHaveBeenCalledTimes(1);
    await advance(200);
    newer.pc.gather(RELAY);
    await advance(4_800);
    expect(older.settled).toHaveBeenCalledWith({ error: expect.any(Error) });
    expect(newer.settled).toHaveBeenCalledWith({ sdp: expect.stringContaining('typ relay') });
    expect(newer.pc.close).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an empty list', []],
    ['no list', undefined],
  ])('refuses %s of servers before opening anything', async (_, servers) => {
    const { settled } = await start(servers, RELAY_ONLY);
    expectRelayUnavailable(settled);
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(construct).not.toHaveBeenCalled();
  });

  it('connects through the given servers only', async () => {
    await start(SERVERS, RELAY_ONLY);
    expect(construct.mock.calls).toEqual([[{ iceServers: SERVERS }]]);
    expect(construct.mock.calls[0][0]).not.toHaveProperty('iceTransportPolicy');
  });

  it('passes the transport policy on', async () => {
    await start(SERVERS, { requireRelay: true, iceTransportPolicy: 'relay' });
    expect(construct.mock.calls).toEqual([[{ iceServers: SERVERS, iceTransportPolicy: 'relay' }]]);
  });
});

describe('an offer without options', () => {
  it('leaves at the early window with a srflx candidate', async () => {
    const { settled, pc } = await start();
    await advance(200);
    pc.gather(SRFLX);
    await advance(1_299);
    expect(settled).not.toHaveBeenCalled();
    await advance(1);
    expect(settled).toHaveBeenCalledWith({ sdp: expect.stringContaining('typ srflx') });
  });

  it('resolves at the cap with host candidates only', async () => {
    const { settled, pc } = await start();
    pc.gather(HOST);
    await advance(5_999);
    expect(settled).not.toHaveBeenCalled();
    await advance(1);
    expect(settled).toHaveBeenCalledWith({ sdp: expect.stringContaining('typ host') });
    expect(pc.close).not.toHaveBeenCalled();
  });

  it('uses the default server and nothing else', async () => {
    await start();
    expect(construct.mock.calls).toEqual([
      [{ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }],
    ]);
    expect(Object.keys(construct.mock.calls[0][0])).toEqual(['iceServers']);
  });
});

describe('callEngine.whatsapp.createOffer', () => {
  it('hands the options to the WebRTC engine, and only when given', async () => {
    const createOffer = jest.spyOn(webrtcEngine, 'createOffer').mockResolvedValue('v=0');
    await callEngine.whatsapp.createOffer(SERVERS, RELAY_ONLY);
    await callEngine.whatsapp.createOffer(SERVERS);
    await callEngine.whatsapp.createOffer();
    expect(createOffer.mock.calls).toEqual([[SERVERS, RELAY_ONLY], [SERVERS], [undefined]]);
    expect(createOffer.mock.calls.map(args => args.length)).toEqual([2, 1, 1]);
  });
});
