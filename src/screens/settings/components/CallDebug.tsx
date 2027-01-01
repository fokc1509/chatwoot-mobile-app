import React, { useState } from 'react';
import { Switch, Text, View } from 'react-native';

import i18n from '@/i18n';
import {
  getLastCallStats,
  isCallDebugAvailable,
  isRelayForced,
  setRelayForced,
} from '@/services/voice/callDebug';
import type { CallStats } from '@/services/voice/callStats';
import { useTailwind } from '@/theme/useTailwind';

const MISSING = '–';

const withUnit = (value: number | undefined, unit: string) =>
  value === undefined ? MISSING : `${value}${unit}`;

const routeOf = ({ localCandidate, remoteCandidate, protocol, relayProtocol }: CallStats) => {
  if (!localCandidate && !remoteCandidate) return MISSING;
  const local = [localCandidate ?? MISSING, relayProtocol].filter(Boolean).join('/');
  const route = `${local} → ${remoteCandidate ?? MISSING}`;
  return protocol ? `${route} (${protocol})` : route;
};

const reconnectsOf = (durations: number[]) =>
  `${durations.length} (${durations.map(ms => `${(ms / 1_000).toFixed(1)} s`).join(', ')})`;

const CallDebugTools = () => {
  const tailwind = useTailwind();
  const [isForced, setIsForced] = useState(isRelayForced);
  const stats = getLastCallStats();

  const toggle = (forced: boolean) => {
    setRelayForced(forced);
    setIsForced(isRelayForced());
  };

  const rows = stats
    ? [
        { key: 'RTT', value: withUnit(stats.rttMs, ' ms') },
        { key: 'LOSS', value: withUnit(stats.lossPercent, '%') },
        { key: 'JITTER', value: withUnit(stats.jitterMs, ' ms') },
        { key: 'ROUTE', value: routeOf(stats) },
        ...(stats.reconnectsMs
          ? [{ key: 'RECONNECTS', value: reconnectsOf(stats.reconnectsMs) }]
          : []),
      ]
    : [];
  const rowStyle = tailwind.style('flex-row items-center justify-between py-1.5');
  const labelStyle = tailwind.style('text-base text-gray-950 font-inter-420-20 leading-[21px]');
  const valueStyle = tailwind.style('text-sm text-gray-900 font-inter-420-20 leading-[18px]');

  return (
    <View style={tailwind.style('px-6 pt-3')}>
      <Text style={tailwind.style('text-sm font-inter-medium-24 leading-[16px] text-gray-700')}>
        {i18n.t('SETTINGS.CALL_DEBUG.TITLE')}
      </Text>
      <View style={rowStyle}>
        <Text style={labelStyle}>{i18n.t('SETTINGS.CALL_DEBUG.FORCE_RELAY')}</Text>
        <Switch
          accessibilityLabel={i18n.t('SETTINGS.CALL_DEBUG.FORCE_RELAY')}
          trackColor={{ true: tailwind.color('bg-blue-800') as string }}
          onValueChange={toggle}
          value={isForced}
        />
      </View>
      {rows.length === 0 ? (
        <Text style={valueStyle}>{i18n.t('SETTINGS.CALL_DEBUG.NO_DATA')}</Text>
      ) : null}
      {rows.map(({ key, value }) => (
        <View key={key} style={rowStyle}>
          <Text style={labelStyle}>{i18n.t(`SETTINGS.CALL_DEBUG.${key}`)}</Text>
          <Text style={valueStyle}>{value}</Text>
        </View>
      ))}
    </View>
  );
};

/** Lab tools for calls, in the dev variant only. */
export const CallDebug = () => (isCallDebugAvailable() ? <CallDebugTools /> : null);
