import NetInfo from '@react-native-community/netinfo';

import { watchNetwork } from '../networkChanges';

const addEventListener = NetInfo.addEventListener as jest.Mock;
const remove = jest.fn();
let report: (state: object) => void = () => {};

const wifi = {
  type: 'wifi',
  isConnected: true,
  isInternetReachable: true,
  details: { ipAddress: '10.0.0.7', ssid: 'home' },
};
const cellular = { type: 'cellular', isConnected: true, details: { carrier: 'x' } };
const none = { type: 'none', isConnected: false, details: null };
const unknown = { type: 'unknown', isConnected: null, details: null };

beforeEach(() => {
  remove.mockReset();
  addEventListener.mockReset().mockImplementation(handler => {
    report = handler;
    return remove;
  });
});

const watch = (...states: object[]) => {
  const listener = jest.fn();
  const stop = watchNetwork(listener);
  states.forEach(state => report(state));
  return { listener, stop, calls: () => listener.mock.calls };
};

const WIFI = { type: 'wifi', isOnline: true };
const CELLULAR = { type: 'cellular', isOnline: true };
const NONE = { type: 'none', isOnline: false };

it('gives the first report without a previous one', () => {
  expect(watch(wifi).calls()).toEqual([[WIFI, null]]);
});

it('tells only changes of type or of being online', () => {
  const { calls } = watch(
    wifi,
    { ...wifi, isInternetReachable: false, details: { ipAddress: '10.0.0.8' } },
    cellular,
    none,
    none,
    wifi,
  );
  expect(calls()).toEqual([
    [WIFI, null],
    [CELLULAR, WIFI],
    [NONE, CELLULAR],
    [WIFI, NONE],
  ]);
});

it('takes an undetermined connection as online', () => {
  expect(watch({ ...wifi, isConnected: null }).calls()).toEqual([[WIFI, null]]);
});

it('takes a network that it does not recognise as online', () => {
  // As Android reports it.
  const unrecognised = { type: 'unknown', isConnected: false, details: null };
  expect(watch(unrecognised).calls()).toEqual([[{ type: 'unknown', isOnline: true }, null]]);
  expect(watch(wifi, unrecognised, wifi).calls()).toEqual([[WIFI, null]]);
});

it('does not take the type unknown as a change', () => {
  const { calls } = watch(wifi, unknown, wifi, unknown, cellular);
  expect(calls()).toEqual([
    [WIFI, null],
    [CELLULAR, WIFI],
  ]);
  // The type becomes known later.
  expect(watch(unknown, wifi).calls()).toEqual([[{ type: 'unknown', isOnline: true }, null]]);
  expect(watch(none, unknown, cellular).calls()).toEqual([
    [NONE, null],
    [{ type: 'unknown', isOnline: true }, NONE],
  ]);
});

it('stops with the subscription, also for a report on its way', () => {
  const { listener, stop } = watch(wifi);
  stop();
  expect(remove).toHaveBeenCalledTimes(1);
  report(cellular);
  expect(listener).toHaveBeenCalledTimes(1);
});

it('never passes on the details', () => {
  const { calls } = watch(wifi, cellular, none, wifi);
  expect(JSON.stringify(calls())).not.toMatch(/details|10\.0|ssid|carrier/);
});
