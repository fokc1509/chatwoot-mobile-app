import type { MediaStream, RTCPeerConnection } from 'react-native-webrtc';

import { callEngine } from '../callEngine';
import { RelayUnavailableError } from '../callErrors';
import {
  setWebrtcConnectedHandler,
  setWebrtcConnectionLostHandler,
  type OfferOptions,
} from '../webrtcEngine';

// Named here so that `requireMock` returns the module the engine requires.
jest.mock('react-native-webrtc');
jest.mock('react-native-incall-manager', () => ({
  default: { setForceSpeakerphoneOn: jest.fn(), start: jest.fn(), stop: jest.fn() },
}));

// A namespace import would be a copy, which the engine does not read.
const webrtc = jest.requireMock<typeof import('react-native-webrtc')>('react-native-webrtc');
const inCallManager = jest.requireMock('react-native-incall-manager').default;

const RELAY = 'candidate:3 1 udp 41885439 203.0.113.1 5000 typ relay';
const SERVERS = [{ urls: 'turn:turn.example.com:3478', username: 'user', credential: 'secret' }];
const NEW_SERVERS = [{ urls: 'turn:turn.example.com:3478', username: 'new', credential: 'other' }];
const RELAY_ONLY = { requireRelay: true } as const;
const SUPERSEDED = { error: new Error('Superseded by a newer call') };

let log: string[];

class FakeConnection {
  iceGatheringState = 'gathering';
  connectionState = 'new';
  localDescription: { type: string; sdp: string } | null = null;
  onicecandidate: ((event: unknown) => void) | null = null;
  onicegatheringstatechange: (() => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  ontrack: ((event: unknown) => void) | null = null;
  addTrack = jest.fn();
  close = jest.fn(() => {
    log.push(`close ${this.index}`);
  });
  createOffer = jest.fn(async () => ({ type: 'offer', sdp: `v=0 ${this.index}` }));
  setLocalDescription = jest.fn(async (description: { type: string; sdp: string }) => {
    this.localDescription = description;
  });

  constructor(readonly index: number) {}

  complete(candidate?: string) {
    if (candidate) {
      this.localDescription = {
        type: 'offer',
        sdp: `${this.localDescription?.sdp}\r\na=${candidate}`,
      };
    }
    this.iceGatheringState = 'complete';
    this.onicegatheringstatechange?.();
  }

  change(state: string) {
    this.connectionState = state;
    this.onconnectionstatechange?.();
  }

  receive() {
    const track = { enabled: true };
    this.ontrack?.({ streams: [{ getAudioTracks: () => [track] }] });
    return track;
  }
}

let connections: FakeConnection[];
let construct: jest.SpyInstance;
let getUserMedia: jest.SpyInstance;
let enabledValues: boolean[];
let track: { enabled: boolean; stop: jest.Mock };
const lost = jest.fn();
const connected = jest.fn();

const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const last = () => connections[connections.length - 1];

const settle = (offer: Promise<string>) => {
  const settled = jest.fn();
  offer.then(
    sdp => settled({ sdp }),
    error => settled({ error }),
  );
  return settled;
};

const openCall = async () => {
  const settled = settle(callEngine.whatsapp.createOffer(SERVERS, RELAY_ONLY));
  await advance(0);
  last().complete(RELAY);
  await advance(0);
  expect(settled).toHaveBeenCalledWith({ sdp: expect.any(String) });
  return last();
};

const replace = async (servers = NEW_SERVERS, options: OfferOptions = RELAY_ONLY) => {
  const settled = settle(callEngine.whatsapp.replaceConnection(servers, options));
  await advance(0);
  return { settled, pc: last() };
};

beforeEach(() => {
  jest.useFakeTimers();
  log = [];
  connections = [];
  enabledValues = [];
  let enabled = true;
  track = {
    stop: jest.fn(() => {
      log.push('stop');
    }),
    get enabled() {
      return enabled;
    },
    set enabled(value) {
      enabled = value;
      enabledValues.push(value);
    },
  };
  // Already a mock, so restoring it keeps its calls.
  jest.mocked(webrtc.mediaDevices.getUserMedia).mockClear();
  construct = jest.spyOn(webrtc, 'RTCPeerConnection').mockImplementation(() => {
    const pc = new FakeConnection(connections.length + 1);
    log.push(`open ${pc.index}`);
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
  setWebrtcConnectionLostHandler(lost);
  setWebrtcConnectedHandler(connected);
});

afterEach(async () => {
  await callEngine.whatsapp.hangup();
  setWebrtcConnectionLostHandler(null);
  setWebrtcConnectedHandler(null);
  jest.clearAllMocks();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('replacing the connection of a call', () => {
  it('closes the old connection first and keeps the microphone track', async () => {
    const old = await openCall();
    inCallManager.setForceSpeakerphoneOn.mockClear();
    const { settled, pc } = await replace();
    pc.complete(RELAY);
    await advance(0);
    expect(settled).toHaveBeenCalledWith({ sdp: expect.stringContaining('v=0 2') });
    expect(log).toEqual(['open 1', 'close 1', 'open 2']);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(old.addTrack.mock.calls[0][0]).toBe(track);
    expect(pc.addTrack.mock.calls).toEqual(old.addTrack.mock.calls);
    expect(track.stop).not.toHaveBeenCalled();
    expect(inCallManager.setForceSpeakerphoneOn).not.toHaveBeenCalled();
    expect(inCallManager.start).not.toHaveBeenCalled();
    expect(inCallManager.stop).not.toHaveBeenCalled();
  });

  it('keeps the session and changes the connection', async () => {
    const before = callEngine.connection();
    await openCall();
    const session = callEngine.session();
    const connection = callEngine.connection();
    expect(connection).not.toBe(before);
    await replace();
    expect(callEngine.session()).toBe(session);
    expect(callEngine.connection()).not.toBe(connection);
  });

  it('connects through the given servers only', async () => {
    await openCall();
    await replace(NEW_SERVERS, { requireRelay: true, iceTransportPolicy: 'relay' });
    expect(construct.mock.calls[1]).toEqual([
      { iceServers: NEW_SERVERS, iceTransportPolicy: 'relay' },
    ]);
    // WebRTC mutates the servers it gets.
    expect(construct.mock.calls[1][0].iceServers[0]).not.toBe(NEW_SERVERS[0]);
    expect(JSON.stringify(construct.mock.calls)).not.toContain('stun:');
  });

  it('refuses an empty list of servers and leaves the connection open', async () => {
    const old = await openCall();
    const connection = callEngine.connection();
    const { settled } = await replace([]);
    expect(callEngine.connection()).toBe(connection);
    expect(settled.mock.calls[0][0].error).toBeInstanceOf(RelayUnavailableError);
    expect(old.close).not.toHaveBeenCalled();
    expect(construct).toHaveBeenCalledTimes(1);
  });

  it('refuses without a session', async () => {
    const connection = callEngine.connection();
    const { settled } = await replace();
    expect(callEngine.connection()).toBe(connection);
    expect(settled).toHaveBeenCalledWith({ error: new Error('No call in progress') });
    expect(construct).not.toHaveBeenCalled();
  });

  it('can be tried again after an offer without a relay', async () => {
    await openCall();
    const watcher = jest.fn();
    callEngine.whatsapp.watchConnection(watcher);
    const first = await replace();
    first.pc.complete();
    await advance(0);
    expect(first.settled.mock.calls[0][0].error).toBeInstanceOf(RelayUnavailableError);
    expect(first.pc.close).toHaveBeenCalledTimes(1);
    expect(track.stop).not.toHaveBeenCalled();
    first.pc.change('closed');

    const second = await replace();
    second.pc.complete(RELAY);
    await advance(0);
    expect(second.settled).toHaveBeenCalledWith({ sdp: expect.stringContaining('typ relay') });
    expect(first.pc.close).toHaveBeenCalledTimes(1);
    expect(second.pc.close).not.toHaveBeenCalled();
    second.pc.change('connected');
    expect(watcher.mock.calls).toEqual([['new'], ['connected']]);
  });

  it.each(['the constructor', 'addTrack', 'createOffer'])(
    'can be tried again after %s fails',
    async step => {
      await openCall();
      construct.mockImplementationOnce(() => {
        if (step === 'the constructor') throw new Error('native');
        const pc = new FakeConnection(2);
        connections.push(pc);
        if (step === 'addTrack') {
          pc.addTrack.mockImplementationOnce(() => {
            throw new Error('native');
          });
        } else pc.createOffer.mockRejectedValueOnce(new Error('native'));
        return pc as unknown as RTCPeerConnection;
      });
      const connection = callEngine.connection();
      const failed = await replace();
      // The old connection is closed, so an answer to its offer is worth nothing.
      expect(callEngine.connection()).not.toBe(connection);
      expect(failed.settled).toHaveBeenCalledWith({ error: new Error('native') });
      connections.forEach(pc => expect(pc.close).toHaveBeenCalledTimes(1));
      expect(track.stop).not.toHaveBeenCalled();

      const next = await replace();
      next.pc.complete(RELAY);
      await advance(0);
      expect(next.settled).toHaveBeenCalledWith({ sdp: expect.stringContaining('typ relay') });
      await callEngine.whatsapp.hangup();
      connections.forEach(pc => expect(pc.close).toHaveBeenCalledTimes(1));
    },
  );

  it('survives the end of an older offer that was still gathering', async () => {
    const older = settle(callEngine.whatsapp.createOffer(SERVERS, RELAY_ONLY));
    await advance(0);
    const { settled, pc } = await replace();
    await advance(1_000);
    pc.complete(RELAY);
    await advance(6_000);
    expect(older).toHaveBeenCalledWith(SUPERSEDED);
    expect(settled).toHaveBeenCalledWith({ sdp: expect.stringContaining('v=0 2') });
    expect(pc.close).not.toHaveBeenCalled();
    expect(track.stop).not.toHaveBeenCalled();
  });
});

describe('muted and on hold', () => {
  it('stays silent at every point of the replacement', async () => {
    const old = await openCall();
    const oldRemote = old.receive();
    await callEngine.setMuted(true);
    await callEngine.setHold(true);
    enabledValues = [];
    const { pc } = await replace();
    expect(track.enabled).toBe(false);
    pc.complete(RELAY);
    await advance(0);
    const remote = pc.receive();
    pc.change('connected');
    expect(remote.enabled).toBe(false);
    expect(track.enabled).toBe(false);
    expect(enabledValues).not.toContain(true);

    await callEngine.setHold(false);
    expect(remote.enabled).toBe(true);
    expect(track.enabled).toBe(false);
    // The streams of the closed connection are gone.
    expect(oldRemote.enabled).toBe(false);
  });

  it('keeps a mute chosen during the replacement', async () => {
    await openCall();
    const { pc } = await replace();
    await callEngine.setMuted(true);
    pc.complete(RELAY);
    await advance(0);
    pc.receive();
    pc.change('connected');
    expect(track.enabled).toBe(false);
  });

  it('ignores a track of the closed connection', async () => {
    const old = await openCall();
    await callEngine.setHold(true);
    await replace();
    expect(old.receive().enabled).toBe(true);
  });
});

describe('the lost connection', () => {
  it.each(['disconnected', 'failed', 'closed'])('is left to the watcher when %s', async state => {
    const pc = await openCall();
    callEngine.whatsapp.watchConnection(jest.fn());
    pc.change(state);
    await advance(60_000);
    expect(lost).not.toHaveBeenCalled();
    const replaced = await replace();
    replaced.pc.change(state);
    await advance(60_000);
    expect(lost).not.toHaveBeenCalled();
  });

  it.each(['disconnected', 'failed', 'closed'])(
    'is left to the watcher when the timer already ran for %s',
    async state => {
      const pc = await openCall();
      pc.change(state);
      await advance(3_999);
      const watcher = jest.fn();
      callEngine.whatsapp.watchConnection(watcher);
      expect(watcher.mock.calls).toEqual([[state]]);
      await advance(60_000);
      expect(lost).not.toHaveBeenCalled();
    },
  );

  it.each(['disconnected', 'failed', 'closed'])(
    'ends an unwatched call 4 s after %s',
    async state => {
      const pc = await openCall();
      pc.change(state);
      await advance(3_999);
      expect(lost).not.toHaveBeenCalled();
      await advance(1);
      expect(lost).toHaveBeenCalledTimes(1);
    },
  );

  it('does not pass a running timer on to the replacement', async () => {
    const old = await openCall();
    old.change('disconnected');
    await advance(3_000);
    const { pc } = await replace();
    pc.change('disconnected');
    await advance(3_999);
    expect(lost).not.toHaveBeenCalled();
    await advance(1);
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it('is not watched in the next session', async () => {
    await openCall();
    const watcher = jest.fn();
    callEngine.whatsapp.watchConnection(watcher);
    const next = await openCall();
    next.change('failed');
    await advance(4_000);
    expect(lost).toHaveBeenCalledTimes(1);
    expect(watcher.mock.calls).toEqual([['new'], ['released']]);
  });
});

describe('the watcher', () => {
  it('follows the current connection only, until the session is released', async () => {
    const old = await openCall();
    old.change('connected');
    const watcher = jest.fn((state: string) => {
      log.push(state);
    });
    callEngine.whatsapp.watchConnection(watcher);
    expect(watcher.mock.calls).toEqual([['connected']]);
    old.change('disconnected');
    const { pc } = await replace();
    old.change('closed');
    pc.change('connecting');
    pc.change('connected');
    await callEngine.whatsapp.hangup();
    await callEngine.whatsapp.hangup();
    pc.change('closed');
    expect(watcher.mock.calls.flat()).toEqual([
      'connected',
      'disconnected',
      'connecting',
      'connected',
      'released',
    ]);
    expect(log.slice(-3)).toEqual(['stop', 'close 2', 'released']);
  });

  it('hears nothing after the release, even when the connected handler hangs up', async () => {
    const pc = await openCall();
    const watcher = jest.fn();
    callEngine.whatsapp.watchConnection(watcher);
    connected.mockImplementationOnce(() => {
      callEngine.whatsapp.hangup();
    });
    pc.change('connected');
    expect(watcher.mock.calls).toEqual([['new'], ['released']]);
  });

  it('hears `connected` once when the connected handler starts watching', async () => {
    const pc = await openCall();
    const watcher = jest.fn();
    connected.mockImplementationOnce(() => callEngine.whatsapp.watchConnection(watcher));
    pc.change('connected');
    expect(watcher.mock.calls).toEqual([['connected']]);
    pc.change('disconnected');
    expect(watcher.mock.calls).toEqual([['connected'], ['disconnected']]);
  });

  it('hears `connected` once when the connected handler replaces the watcher', async () => {
    const pc = await openCall();
    const first = jest.fn();
    const second = jest.fn();
    callEngine.whatsapp.watchConnection(first);
    connected.mockImplementationOnce(() => callEngine.whatsapp.watchConnection(second));
    pc.change('connected');
    expect(first.mock.calls).toEqual([['new']]);
    expect(second.mock.calls).toEqual([['connected']]);
  });

  it('cannot stop the next call from opening when it throws on the release', async () => {
    await openCall();
    callEngine.whatsapp.watchConnection(state => {
      if (state === 'released') throw new Error('watcher');
    });
    const next = await openCall();
    expect(next.index).toBe(2);
    expect(next.close).not.toHaveBeenCalled();
  });

  it('is released at once without a session', () => {
    const watcher = jest.fn();
    callEngine.whatsapp.watchConnection(watcher);
    expect(watcher.mock.calls).toEqual([['released']]);
  });

  it('is told of a closed connection after a failed replacement', async () => {
    await openCall();
    const { pc } = await replace();
    pc.complete();
    await advance(0);
    const watcher = jest.fn();
    callEngine.whatsapp.watchConnection(watcher);
    expect(watcher.mock.calls).toEqual([['closed']]);
  });
});

test('the connected handler fires once per connection', async () => {
  const old = await openCall();
  old.change('connected');
  old.change('disconnected');
  old.change('connected');
  expect(connected).toHaveBeenCalledTimes(1);
  const { pc } = await replace();
  old.change('connected');
  expect(connected).toHaveBeenCalledTimes(1);
  pc.change('connected');
  pc.change('disconnected');
  pc.change('connected');
  expect(connected).toHaveBeenCalledTimes(2);
});

describe('a replacement that is overtaken while it gathers', () => {
  it('rejects and leaves nothing open after a hangup', async () => {
    await openCall();
    const { settled, pc } = await replace();
    await callEngine.whatsapp.hangup();
    await advance(0);
    // At once, not when the gathering ends.
    expect(settled.mock.calls).toEqual([[SUPERSEDED]]);
    expect(track.stop).toHaveBeenCalledTimes(1);
    pc.complete(RELAY);
    await advance(6_000);
    expect(settled.mock.calls).toEqual([[SUPERSEDED]]);
    connections.forEach(each => expect(each.close).toHaveBeenCalledTimes(1));
    expect(construct).toHaveBeenCalledTimes(2);
  });

  it('rejects for a newer replacement and keeps the track live', async () => {
    await openCall();
    const first = await replace();
    const second = await replace();
    expect(first.settled.mock.calls).toEqual([[SUPERSEDED]]);
    expect(log).toEqual(['open 1', 'close 1', 'open 2', 'close 2', 'open 3']);
    await advance(1_000);
    second.pc.complete(RELAY);
    await advance(6_000);
    expect(first.settled.mock.calls).toEqual([[SUPERSEDED]]);
    expect(second.settled).toHaveBeenCalledWith({ sdp: expect.stringContaining('v=0 3') });
    expect(second.pc.close).not.toHaveBeenCalled();
    expect(track.stop).not.toHaveBeenCalled();
  });

  it('rejects for a new session and leaves that one alone', async () => {
    await openCall();
    const { settled, pc } = await replace();
    const next = await openCall();
    await advance(6_000);
    expect(settled.mock.calls).toEqual([[SUPERSEDED]]);
    expect(pc.close).toHaveBeenCalledTimes(1);
    expect(next.close).not.toHaveBeenCalled();
    expect(track.stop).toHaveBeenCalledTimes(1);
  });
});
