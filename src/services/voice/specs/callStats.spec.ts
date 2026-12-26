import { toCallStats } from '../callStats';

type Entry = Record<string, unknown> & { id: string };

const reportOf = (...entries: Entry[]) => new Map(entries.map(entry => [entry.id, entry]));

const LOCAL = {
  id: 'L1',
  type: 'local-candidate',
  candidateType: 'relay',
  protocol: 'udp',
  relayProtocol: 'tls',
  address: '203.0.113.7',
  ip: '203.0.113.7',
  port: 50000,
  url: 'turn:turn.test:3478',
  relatedAddress: '192.168.0.5',
};
const REMOTE = {
  id: 'R1',
  type: 'remote-candidate',
  candidateType: 'srflx',
  protocol: 'udp',
  address: '198.51.100.9',
  port: 40000,
};
const PAIR = {
  id: 'P1',
  type: 'candidate-pair',
  state: 'succeeded',
  nominated: true,
  localCandidateId: 'L1',
  remoteCandidateId: 'R1',
  currentRoundTripTime: 0.045,
};
const OLD_PAIR = {
  ...PAIR,
  id: 'P0',
  localCandidateId: 'L0',
  currentRoundTripTime: 0.9,
};
const OLD_LOCAL = { ...LOCAL, id: 'L0', candidateType: 'host' };
const INBOUND = {
  id: 'I1',
  type: 'inbound-rtp',
  kind: 'audio',
  packetsLost: 5,
  packetsReceived: 95,
  jitter: 0.012,
};
const TRANSPORT = { id: 'T1', type: 'transport', selectedCandidatePairId: 'P1' };
const RELAYED = {
  rttMs: 45,
  lossPercent: 5,
  jitterMs: 12,
  localCandidate: 'relay',
  remoteCandidate: 'srflx',
  protocol: 'udp',
  relayProtocol: 'tls',
};

describe('toCallStats', () => {
  it('reads the pair that the transport selected', () => {
    const report = reportOf(OLD_LOCAL, OLD_PAIR, LOCAL, REMOTE, PAIR, INBOUND, TRANSPORT);
    expect(toCallStats(report)).toEqual(RELAYED);
  });

  it('falls back to the nominated pair that succeeded', () => {
    const waiting = { ...OLD_PAIR, state: 'in-progress' };
    const unused = { ...OLD_PAIR, id: 'P2', nominated: false };
    const report = reportOf(OLD_LOCAL, waiting, unused, LOCAL, REMOTE, PAIR, INBOUND);
    expect(toCallStats(report)).toEqual(RELAYED);
    expect(toCallStats(reportOf(...report.values(), { id: 'T1', type: 'transport' }))).toEqual(
      RELAYED,
    );
  });

  it('gives nothing for an empty report', () => {
    expect(toCallStats(new Map())).toEqual({});
  });

  it('leaves out what was not measured', () => {
    const noPackets = { ...INBOUND, packetsLost: 0, packetsReceived: 0, jitter: undefined };
    expect(toCallStats(reportOf(noPackets))).toEqual({});
    expect(toCallStats(reportOf({ ...PAIR, currentRoundTripTime: undefined }))).toEqual({});
  });

  it('counts only received audio, and no negative loss', () => {
    const video = { ...INBOUND, id: 'V1', kind: 'video', packetsLost: 50 };
    const duplicated = { ...INBOUND, packetsLost: -3 };
    expect(toCallStats(reportOf(video, duplicated))).toEqual({ lossPercent: 0, jitterMs: 12 });
  });

  it.each([
    ['udp', 'udp'],
    ['tcp', 'tcp'],
    ['tls', 'tls'],
    ['turn:203.0.113.7', undefined],
    ['', undefined],
    [undefined, undefined],
  ])('reads the protocol to the relay: %s', (relayProtocol, expected) => {
    const report = reportOf({ ...LOCAL, relayProtocol }, REMOTE, PAIR);
    expect(toCallStats(report).relayProtocol).toBe(expected);
  });

  it('holds no address', () => {
    const report = reportOf(LOCAL, REMOTE, PAIR, INBOUND, TRANSPORT);
    expect(JSON.stringify(toCallStats(report))).not.toMatch(/\d+\.\d+\.\d+\.\d+|turn:|port/);
  });
});
