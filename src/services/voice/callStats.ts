type Entry = Record<string, unknown>;

/** Numbers and candidate types only: never an address. */
export type CallStats = {
  rttMs?: number;
  lossPercent?: number;
  jitterMs?: number;
  /** host, srflx, prflx or relay */
  localCandidate?: string;
  remoteCandidate?: string;
  protocol?: string;
  /** How this device reaches the relay: udp, tcp or tls. */
  relayProtocol?: string;
  /** From each loss until connected again; absent when there was none. */
  reconnectsMs?: number[];
};

const toMs = (seconds: unknown) =>
  typeof seconds === 'number' ? Math.round(seconds * 1_000) : undefined;
const RELAY_PROTOCOLS: unknown[] = ['udp', 'tcp', 'tls'];

const toText = (value: unknown) => (typeof value === 'string' ? value : undefined);

const selectedPair = (report: Map<string, Entry>, entries: Entry[]) => {
  const transport = entries.find(
    entry => entry.type === 'transport' && entry.selectedCandidatePairId,
  );
  const selected = report.get(String(transport?.selectedCandidatePairId));
  return (
    selected ??
    entries.find(
      entry => entry.type === 'candidate-pair' && entry.nominated && entry.state === 'succeeded',
    )
  );
};

const lossPercent = (inbound: Entry | undefined) => {
  if (typeof inbound?.packetsLost !== 'number') return undefined;
  if (typeof inbound.packetsReceived !== 'number') return undefined;
  // Duplicated packets make the count negative.
  const lost = Math.max(0, inbound.packetsLost);
  const total = lost + inbound.packetsReceived;
  return total ? Math.round((lost / total) * 1_000) / 10 : undefined;
};

/** The figures of a WebRTC statistics report; what was not measured is left out. */
export const toCallStats = (report: Map<string, Entry>): CallStats => {
  const entries = [...report.values()];
  const pair = selectedPair(report, entries);
  const local = report.get(String(pair?.localCandidateId));
  const remote = report.get(String(pair?.remoteCandidateId));
  const inbound = entries.find(entry => entry.type === 'inbound-rtp' && entry.kind === 'audio');
  const stats: CallStats = {
    rttMs: toMs(pair?.currentRoundTripTime),
    lossPercent: lossPercent(inbound),
    jitterMs: toMs(inbound?.jitter),
    localCandidate: toText(local?.candidateType),
    remoteCandidate: toText(remote?.candidateType),
    protocol: toText(local?.protocol),
    relayProtocol: RELAY_PROTOCOLS.includes(local?.relayProtocol)
      ? toText(local?.relayProtocol)
      : undefined,
  };
  return Object.fromEntries(Object.entries(stats).filter(([, value]) => value !== undefined));
};
