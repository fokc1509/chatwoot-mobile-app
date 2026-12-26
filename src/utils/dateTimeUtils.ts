import { fromUnixTime, formatDistanceToNow, isSameDay, format, differenceInDays } from 'date-fns';
import ptBR from 'date-fns/locale/pt-BR';
import i18n from '@/i18n';
import { UnixTimestamp } from '@/types';

const isPtBR = () => i18n.locale === 'pt_BR';

// Singular and plural short units, keyed by the English unit of formatRelativeTime.
const PT_BR_SHORT_UNITS: Record<string, [string, string]> = {
  minute: ['min', 'min'],
  hour: ['h', 'h'],
  day: ['d', 'd'],
  month: ['mês', 'meses'],
  year: ['ano', 'anos'],
};

const formatShortFormPtBR = (time: string, withAgo: boolean) => {
  const match = /(\d+|an?) (minute|hour|day|month|year)s? ago$/.exec(time);
  // No match for "in 1 minute" (server clock ahead of the phone).
  if (!match || time.startsWith('less than')) {
    return 'agora';
  }
  const count = Number(match[1]) || 1;
  const [singular, plural] = PT_BR_SHORT_UNITS[match[2]];
  return `${withAgo ? 'há ' : ''}${count} ${count === 1 ? singular : plural}`;
};

export const formatRelativeTime = (time: number) => {
  const unixTime = fromUnixTime(time);
  return formatDistanceToNow(unixTime, { addSuffix: true });
};

export const formatTimeToShortForm = (time: string, withAgo = false) => {
  if (isPtBR()) {
    return formatShortFormPtBR(time, withAgo);
  }
  const suffix = withAgo ? ' ago' : '';
  const timeMappings: { [key: string]: string } = {
    'less than a minute ago': 'now',
    'a minute ago': `1m${suffix}`,
    'an hour ago': `1h${suffix}`,
    'a day ago': `1d${suffix}`,
    'a month ago': `1mo${suffix}`,
    'a year ago': `1y${suffix}`,
  };
  // Check if the time string is one of the specific cases
  if (timeMappings[time]) {
    return timeMappings[time];
  }
  const convertToShortTime = time
    .replace(/about|over|almost|/g, '')
    .replace(' minute ago', `m${suffix}`)
    .replace(' minutes ago', `m${suffix}`)
    .replace(' hour ago', `h${suffix}`)
    .replace(' hours ago', `h${suffix}`)
    .replace(' day ago', `d${suffix}`)
    .replace(' days ago', `d${suffix}`)
    .replace(' month ago', `mo${suffix}`)
    .replace(' months ago', `mo${suffix}`)
    .replace(' year ago', `y${suffix}`)
    .replace(' years ago', `y${suffix}`);
  return convertToShortTime;
};

/** Formats with the pattern of the app language: 24-hour, Portuguese months for pt_BR. */
export const formatDateTime = (time: UnixTimestamp, englishFormat: string, ptBRFormat: string) =>
  isPtBR()
    ? format(fromUnixTime(time), ptBRFormat, { locale: ptBR })
    : format(fromUnixTime(time), englishFormat);

export const formatDate = (date: UnixTimestamp) => {
  const dateObj = fromUnixTime(date);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  if (isSameDay(dateObj, today)) {
    return i18n.t('CONVERSATION.TODAY');
  }
  if (isSameDay(dateObj, yesterday)) {
    return i18n.t('CONVERSATION.YESTERDAY');
  }
  return formatDateTime(date, 'MMM dd, yyyy', "d 'de' MMM 'de' yyyy");
};

export const unixTimestampToReadableTime = (unixTimestamp: number) => {
  const date = new Date(unixTimestamp * 1000); // Convert Unix timestamp to milliseconds
  const hours = date.getHours();
  const minutes = date.getMinutes().toString().padStart(2, '0');
  if (isPtBR()) {
    return `${hours.toString().padStart(2, '0')}:${minutes}`;
  }
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const formattedHours = (hours % 12 || 12).toString().padStart(2, '0');

  return `${formattedHours}:${minutes} ${ampm}`;
};

export const getDayDifferenceFromNow = (now: Date, timestampInSeconds: UnixTimestamp) => {
  return differenceInDays(now, fromUnixTime(timestampInSeconds));
};

export const hasOneDayPassed = (timestamp: UnixTimestamp) => {
  if (!timestamp) return true;
  return getDayDifferenceFromNow(new Date(), timestamp) >= 1;
};

export const messageStamp = ({
  time,
  dateFormat = 'h:mm a',
}: {
  time: number;
  dateFormat?: string;
}) => {
  const unixTime = fromUnixTime(time);
  return format(unixTime, dateFormat);
};
