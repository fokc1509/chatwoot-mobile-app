import { AppState } from 'react-native';

import {
  PROFILE_REFRESH_INTERVAL_MS,
  registerProfileRefresh,
  shouldRefreshProfile,
} from '../profileRefresh';

const remove = jest.fn();

jest.mock('react-native', () => ({
  // jest-expo loads expo-modules-core through this mock, which reads Platform.select.
  Platform: { OS: 'ios', select: (options: Record<string, unknown>) => options.ios },
  AppState: { addEventListener: jest.fn() },
}));
jest.mock('@/store/auth/authActions', () => ({
  authActions: { refreshProfile: jest.fn(() => 'refreshProfile-thunk') },
}));

const addEventListener = AppState.addEventListener as jest.Mock;

describe('shouldRefreshProfile', () => {
  it('waits a full minute between refreshes', () => {
    expect(shouldRefreshProfile(1000, 1000)).toBe(false);
    expect(shouldRefreshProfile(1000, 1000 + PROFILE_REFRESH_INTERVAL_MS - 1)).toBe(false);
    expect(shouldRefreshProfile(1000, 1000 + PROFILE_REFRESH_INTERVAL_MS)).toBe(true);
  });

  it('does not get stuck when the device clock goes back', () => {
    expect(shouldRefreshProfile(5000, 4000)).toBe(true);
  });
});

describe('registerProfileRefresh', () => {
  const now = jest.spyOn(Date, 'now');
  const at = (seconds: number, status: string) => {
    now.mockReturnValue(seconds * 1000);
    addEventListener.mock.calls[0][1](status);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    addEventListener.mockReturnValue({ remove });
    now.mockReturnValue(0);
  });
  afterAll(() => now.mockRestore());

  it('refreshes on return to the foreground, at most once a minute', () => {
    const dispatch = jest.fn();
    registerProfileRefresh(dispatch);
    at(30, 'active');
    expect(dispatch).not.toHaveBeenCalled();
    at(61, 'active');
    at(90, 'active');
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith('refreshProfile-thunk');
    at(121, 'active');
    expect(dispatch).toHaveBeenCalledTimes(2);
  });

  it('ignores background and inactive transitions', () => {
    const dispatch = jest.fn();
    registerProfileRefresh(dispatch);
    at(300, 'background');
    at(301, 'inactive');
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('returns a cleanup that removes the subscription', () => {
    registerProfileRefresh(jest.fn())();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
