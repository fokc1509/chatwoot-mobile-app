import { AppState, type AppStateStatus } from 'react-native';

import { EVENT_WAIT_MS, INTERVAL_MS, leadReload } from '../leadReload';

const load = jest.fn<Promise<unknown>, []>();
const removeListener = jest.fn();
let listeners: ((status: AppStateStatus) => void)[] = [];

const IN_LIST = { displayId: 1, assigneeIds: [] };
const OUTSIDE = { displayId: 50, assigneeIds: [8] };
const interessa = jest.fn(({ displayId }: { displayId: number }) => displayId === 1);

const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const start = () => leadReload.start({ load, interessa });
const goTo = (status: AppStateStatus) => {
  AppState.currentState = status;
  listeners.forEach(listener => listener(status));
};
const deferred = () => {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
/** Started, with the first load already out of the 5 s window and the calls cleared. */
const open = async () => {
  start();
  await advance(EVENT_WAIT_MS);
  load.mockClear();
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  load.mockReset().mockResolvedValue(undefined);
  listeners = [];
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    const entry = listener as (status: AppStateStatus) => void;
    listeners.push(entry);
    return {
      remove: () => {
        removeListener();
        listeners = listeners.filter(other => other !== entry);
      },
    } as ReturnType<typeof AppState.addEventListener>;
  });
});

afterEach(() => {
  leadReload.stop();
  jest.useRealTimers();
});

describe('start and stop', () => {
  it('loads at once and then every 60 s', async () => {
    start();
    expect(load).toHaveBeenCalledTimes(1);

    await advance(INTERVAL_MS - 1);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(INTERVAL_MS);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('started twice, doubles neither the listeners nor the interval', async () => {
    start();
    await open();
    expect(listeners).toHaveLength(1);

    leadReload.onEvent(IN_LIST);
    await advance(EVENT_WAIT_MS);
    expect(load).toHaveBeenCalledTimes(1);

    await advance(INTERVAL_MS - EVENT_WAIT_MS);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('stop cancels the interval, the listener and the scheduled reload', async () => {
    await open();
    leadReload.onEvent(IN_LIST);
    leadReload.onEvent(IN_LIST);
    leadReload.stop();
    load.mockClear();
    expect(listeners).toHaveLength(0);

    await advance(INTERVAL_MS * 2);
    expect(load).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('stop during a load cancels the one that waited for it', async () => {
    await open();
    const running = deferred();
    load.mockReturnValueOnce(running.promise);
    leadReload.reloadNow();
    leadReload.reloadNow();
    leadReload.stop();
    running.resolve();
    await advance(INTERVAL_MS);

    expect(load).toHaveBeenCalledTimes(1);
  });

  it('does nothing while stopped', async () => {
    const reflected = jest.fn(() => false);
    const calls = async () => {
      leadReload.stop();
      leadReload.onEvent(IN_LIST);
      leadReload.request();
      await leadReload.reloadNow();
      await leadReload.reloadUntil(reflected);
      await advance(INTERVAL_MS);
    };
    await calls();
    await open();
    await calls();

    expect(load).not.toHaveBeenCalled();
    expect(interessa).not.toHaveBeenCalled();
    expect(reflected).not.toHaveBeenCalled();
  });

  // Account switch: the new one cannot wait for the request of the previous one.
  it('restarted during a load, loads at once and ignores the end of the previous one', async () => {
    const previous = deferred();
    load.mockReturnValueOnce(previous.promise);
    start();
    const current = deferred();
    const loadCurrent = jest.fn(() => current.promise);
    leadReload.start({ load: loadCurrent, interessa });
    expect(loadCurrent).toHaveBeenCalledTimes(1);

    previous.resolve();
    await advance(EVENT_WAIT_MS);
    // Still the first load of the current one: any event asks for one more.
    leadReload.onEvent(OUTSIDE);
    current.resolve();
    await advance(0);
    expect(loadCurrent).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('events', () => {
  it('during the first load, any conversation asks for just one more at the end of 5 s', async () => {
    const first = deferred();
    load.mockReturnValueOnce(first.promise);
    start();
    leadReload.onEvent(OUTSIDE);
    leadReload.onEvent(OUTSIDE);
    await advance(EVENT_WAIT_MS - 1);
    first.resolve();
    await advance(0);
    expect(load).toHaveBeenCalledTimes(1);

    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(EVENT_WAIT_MS * 2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('ignores the burst of conversations that are not of the list', async () => {
    await open();
    for (let i = 0; i < 200; i += 1) leadReload.onEvent({ displayId: 1000 + i, assigneeIds: [8] });
    await advance(EVENT_WAIT_MS);

    expect(load).not.toHaveBeenCalled();
  });

  it('reloads at once, and only once, for one of the list', async () => {
    await open();
    leadReload.onEvent(IN_LIST);
    expect(load).toHaveBeenCalledTimes(1);

    await advance(EVENT_WAIT_MS * 2);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('turns 10 events in 1 s into one reload at once and another at the end of the 5 s', async () => {
    await open();
    for (let i = 0; i < 10; i += 1) {
      leadReload.onEvent(IN_LIST);
      await advance(100);
    }
    expect(load).toHaveBeenCalledTimes(1);

    await advance(EVENT_WAIT_MS - 1001);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(EVENT_WAIT_MS * 2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a load slower than the 5 s does not hold the next ones', async () => {
    await open();
    const slow = deferred();
    load.mockReturnValueOnce(slow.promise);
    leadReload.onEvent(IN_LIST);
    leadReload.onEvent(IN_LIST);
    await advance(EVENT_WAIT_MS * 2);
    expect(load).toHaveBeenCalledTimes(1);

    slow.resolve();
    await advance(0);
    expect(load).toHaveBeenCalledTimes(2);

    await advance(EVENT_WAIT_MS);
    leadReload.onEvent(IN_LIST);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('a clock set back does not hold the reloads', async () => {
    await open();
    leadReload.onEvent(IN_LIST);
    jest.setSystemTime(Date.now() - 60 * INTERVAL_MS);
    leadReload.onEvent(IN_LIST);
    await advance(EVENT_WAIT_MS);

    expect(load).toHaveBeenCalledTimes(2);
  });

  it('request reloads without asking whose the event is, within the same 5 s', async () => {
    await open();
    leadReload.request();
    leadReload.request();
    expect(load).toHaveBeenCalledTimes(1);

    await advance(EVENT_WAIT_MS);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('in background', () => {
  beforeEach(open);

  it('the interval does not reload; the return does, once', async () => {
    goTo('background');
    await advance(INTERVAL_MS * 3);
    expect(load).not.toHaveBeenCalled();

    goTo('active');
    await advance(EVENT_WAIT_MS);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('returning less than 60 s after the last load does not reload', async () => {
    goTo('background');
    await advance(INTERVAL_MS - EVENT_WAIT_MS - 1);
    goTo('active');

    expect(load).not.toHaveBeenCalled();
  });

  it('counts from the last load that worked, not from the one that failed', async () => {
    load.mockRejectedValueOnce(new Error('HTTP 500'));
    await advance(INTERVAL_MS - EVENT_WAIT_MS);
    expect(load).toHaveBeenCalledTimes(1);

    goTo('background');
    await advance(EVENT_WAIT_MS);
    goTo('active');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['an event', () => leadReload.onEvent(IN_LIST)],
    ['a reconnection', () => leadReload.request()],
  ])('%s is only remembered, and the return reloads once', async (_, notify) => {
    goTo('background');
    notify();
    notify();
    await advance(EVENT_WAIT_MS);
    expect(load).not.toHaveBeenCalled();

    goTo('active');
    expect(load).toHaveBeenCalledTimes(1);

    // Nothing left to recover: another return does not reload.
    await advance(EVENT_WAIT_MS);
    goTo('background');
    goTo('active');
    await advance(EVENT_WAIT_MS);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a reload already scheduled waits for the return', async () => {
    leadReload.onEvent(IN_LIST);
    leadReload.onEvent(IN_LIST);
    await advance(0);
    goTo('background');
    await advance(EVENT_WAIT_MS * 2);
    expect(load).toHaveBeenCalledTimes(1);

    goTo('active');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('stop forgets what was missed', async () => {
    goTo('background');
    leadReload.onEvent(IN_LIST);
    leadReload.stop();
    AppState.currentState = 'active';
    start();
    await advance(0);
    load.mockClear();
    goTo('background');
    goTo('active');
    await advance(EVENT_WAIT_MS);

    expect(load).not.toHaveBeenCalled();
  });

  // A call push can start the app without showing it.
  it('started there, leaves the first load for the return', async () => {
    goTo('background');
    start();
    await advance(INTERVAL_MS);
    expect(load).not.toHaveBeenCalled();

    goTo('active');
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('reloadNow', () => {
  beforeEach(open);

  it('ignores the 5 s and takes the place of the scheduled reload', async () => {
    leadReload.onEvent(IN_LIST);
    leadReload.onEvent(IN_LIST);
    await advance(100);
    const running = deferred();
    load.mockReturnValueOnce(running.promise);
    const done = jest.fn();
    leadReload.reloadNow().then(done);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(0);
    expect(done).not.toHaveBeenCalled();

    running.resolve();
    await advance(0);
    expect(done).toHaveBeenCalledTimes(1);
    await advance(EVENT_WAIT_MS * 2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('during a load, waits for it and asks for just one more, at the end of the 5 s', async () => {
    const running = deferred();
    load.mockReturnValueOnce(running.promise);
    leadReload.reloadNow();
    const done = jest.fn();
    leadReload.reloadNow().then(done);
    leadReload.reloadNow();
    expect(load).toHaveBeenCalledTimes(1);

    running.resolve();
    await advance(EVENT_WAIT_MS - 1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(1);

    await advance(INTERVAL_MS / 2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a failure does not reject and does not hold the next ones', async () => {
    load.mockRejectedValueOnce(new Error('HTTP 500'));
    await expect(leadReload.reloadNow()).resolves.toBeUndefined();
    await leadReload.reloadNow();

    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('reloadUntil', () => {
  beforeEach(open);

  it('reloads once when the list already shows the action', async () => {
    await leadReload.reloadUntil(() => true);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reloads one more time, and only one, when it does not', async () => {
    await leadReload.reloadUntil(() => false);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('goes after the load in progress, which may be from before the action', async () => {
    const before = deferred();
    load.mockReturnValueOnce(before.promise);
    leadReload.onEvent(IN_LIST);
    let reflected = false;
    load.mockImplementationOnce(async () => {
      reflected = true;
    });
    const until = leadReload.reloadUntil(() => reflected);
    before.resolve();
    await until;

    expect(load).toHaveBeenCalledTimes(2);
    expect(reflected).toBe(true);
  });

  it('stopped in the middle, ends without another load', async () => {
    const running = deferred();
    load.mockReturnValueOnce(running.promise);
    const until = leadReload.reloadUntil(() => false);
    leadReload.stop();
    running.resolve();
    await until;

    expect(load).toHaveBeenCalledTimes(1);
  });
});
