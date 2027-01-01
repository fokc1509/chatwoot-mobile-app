import { AppState } from 'react-native';

export const INTERVAL_MS = 60_000;
/** At most one reload by event in this time; the extra ones become one at its end. */
export const EVENT_WAIT_MS = 5_000;

/** A change in a conversation, as the socket tells it. */
export interface LeadEvent {
  displayId: number;
  /** Empty when the assignee is not a user. */
  assigneeIds: number[];
}

interface ReloadOptions {
  /** Brings the list and stores it; rejects when it fails. */
  load: () => Promise<unknown>;
  /** Whether the event is of this list. */
  interessa: (event: LeadEvent) => boolean;
}

const isHidden = () => AppState.currentState === 'background';

// Each start has its own engine: the end of a request from before an account change says nothing to
// the current one.
const createEngine = ({ load, interessa }: ReloadOptions) => {
  let stopped = false;
  let loaded = false;
  let running: Promise<void> | null = null;
  /** Asked for during a load, which may have read the list before the change. */
  let askedWhileRunning = false;
  /** Asked for in background. */
  let missed = false;
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  let lastLoadAt = -Infinity;
  let lastSuccessAt = -Infinity;

  const cancelScheduled = () => {
    clearTimeout(scheduled);
    scheduled = undefined;
  };

  const attempt = async () => {
    try {
      await load();
      loaded = true;
      lastSuccessAt = Date.now();
    } catch {
      // The list keeps its own error state; the next reload tries again.
    }
  };

  const reloadNow = async (): Promise<void> => {
    if (stopped) return;
    cancelScheduled();
    if (running) {
      askedWhileRunning = true;
      await running;
      return;
    }

    missed = false;
    lastLoadAt = Date.now();
    running = attempt();
    await running;
    running = null;

    if (askedWhileRunning) {
      askedWhileRunning = false;
      request();
    }
  };

  const request = () => {
    if (stopped || scheduled !== undefined) return;
    if (isHidden()) {
      missed = true;
      return;
    }
    const elapsed = Date.now() - lastLoadAt;
    // Negative when the device clock was set back.
    if (elapsed < 0 || elapsed >= EVENT_WAIT_MS) {
      reloadNow();
      return;
    }
    scheduled = setTimeout(() => {
      scheduled = undefined;
      request();
    }, EVENT_WAIT_MS - elapsed);
  };

  const onEvent = (event: LeadEvent) => {
    // During the first load there is no list to compare with: any event asks for one more.
    if (running && !loaded) askedWhileRunning = true;
    else if (interessa(event)) request();
  };

  const interval = setInterval(() => {
    if (!isHidden()) request();
  }, INTERVAL_MS);
  const subscription = AppState.addEventListener('change', status => {
    if (status !== 'active') return;
    if (missed || Date.now() - lastSuccessAt >= INTERVAL_MS) request();
  });

  const stop = () => {
    stopped = true;
    cancelScheduled();
    clearInterval(interval);
    subscription.remove();
  };

  return { reloadNow, request, onEvent, stop };
};

let engine: ReturnType<typeof createEngine> | null = null;

/**
 * When to reload the broker's list: on start, every 60 s, on return to the app, on reconnection and
 * by event of the inbox. In background it only remembers, and the return reloads. Everything but
 * `start` does nothing while stopped.
 */
export const leadReload = {
  start(options: ReloadOptions): void {
    engine?.stop();
    engine = createEngine(options);
    engine.request();
  },

  stop(): void {
    engine?.stop();
    engine = null;
  },

  onEvent(event: LeadEvent): void {
    engine?.onEvent(event);
  },

  /** Reloads within the limit of one in 5 s. */
  request(): void {
    engine?.request();
  },

  /** Reloads without waiting for the 5 s. During a load, waits for it and leaves another asked for. */
  async reloadNow(): Promise<void> {
    await engine?.reloadNow();
  },

  /**
   * Reloads until the list shows an action just done. The load already in progress may be from
   * before it: in that case, one more.
   */
  async reloadUntil(reflected: () => boolean): Promise<void> {
    const current = engine;
    if (!current) return;
    await current.reloadNow();
    if (!reflected()) await current.reloadNow();
  },
};
