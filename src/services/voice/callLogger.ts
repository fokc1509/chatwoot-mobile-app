import * as Sentry from '@sentry/react-native';

export const callLogger = {
  // Never pass SDP or phone numbers.
  debug: (step: string, callSid: string) => {
    if (__DEV__) console.log(`[call] ${step}`, callSid);
  },
  reportFailure: (failure: string, error: unknown) => {
    Sentry.captureException(error, { tags: { 'voice.failure': failure } });
  },
};
