import React from 'react';
import { act, create } from 'react-test-renderer';

import { showsHoldControl } from '@/store/call/arqosCallSelectors';
import type { LiveCall, PlacingCall } from '@/store/call/callTypes';

import { callStatusText } from '../../utils/callStatusText';
import { useScreenCall } from '../useScreenCall';

let mockPlacing: PlacingCall | null = null;
jest.mock('@/hooks', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector({ calls: { calls: [], localCallSid: null, placingCall: mockPlacing } }),
}));
jest.mock('@/i18n', () => ({ __esModule: true, default: { t: (key: string) => key } }));

const screenCall = async (placing: PlacingCall) => {
  mockPlacing = placing;
  let call: LiveCall | null = null;
  const Host = () => {
    call = useScreenCall();
    return null;
  };
  await act(async () => {
    create(<Host />);
  });
  return call! as LiveCall;
};

test('a call being placed through Arqos has no hold', async () => {
  expect(showsHoldControl(await screenCall({ backend: 'arqos' }), false)).toBe(false);
  expect(showsHoldControl(await screenCall({}), false)).toBe(true);
});

test('an outbound Arqos call reads as calling, then ringing, then the timer', async () => {
  const placing = await screenCall({ backend: 'arqos', provider: 'whatsapp' });
  const text = (call: LiveCall, isConnected = false) =>
    callStatusText(call, '00:05', { isConnected, isConnecting: false, isIncoming: false });
  expect(text(placing)).toBe('CONVERSATION.VOICE_WIDGET.CALLING');
  const ringing = { ...placing, callSid: 'wacid.1' };
  expect(text(ringing)).toBe('CONVERSATION.VOICE_WIDGET.RINGING');
  expect(text({ ...ringing, isActive: true }, true)).toBe('00:05');
});
