import i18n from '@/i18n';
import {
  formatDate,
  formatDateTime,
  formatTimeToShortForm,
  formatRelativeTime,
  unixTimestampToReadableTime,
} from '@/utils/dateTimeUtils';

const initialLocale = i18n.locale;

beforeEach(() => {
  i18n.locale = 'en';
});

afterAll(() => {
  i18n.locale = initialLocale;
});

describe('#dynamicTime', () => {
  it('returns correct value', () => {
    Date.now = jest.fn(() => new Date(Date.UTC(2023, 1, 14)).valueOf());
    expect(formatRelativeTime(1612971343)).toEqual('about 2 years ago');
  });
});

describe('formatTimeToShortForm', () => {
  it('should handle special cases', () => {
    expect(formatTimeToShortForm('less than a minute ago')).toBe('now');
    expect(formatTimeToShortForm('a minute ago')).toBe('1m');
    expect(formatTimeToShortForm('an hour ago')).toBe('1h');
    expect(formatTimeToShortForm('a day ago')).toBe('1d');
    expect(formatTimeToShortForm('a month ago')).toBe('1mo');
    expect(formatTimeToShortForm('a year ago')).toBe('1y');
  });

  it('should handle special cases with "ago" suffix', () => {
    expect(formatTimeToShortForm('less than a minute ago', true)).toBe('now');
    expect(formatTimeToShortForm('a minute ago', true)).toBe('1m ago');
    expect(formatTimeToShortForm('an hour ago', true)).toBe('1h ago');
    expect(formatTimeToShortForm('a day ago', true)).toBe('1d ago');
    expect(formatTimeToShortForm('a month ago', true)).toBe('1mo ago');
    expect(formatTimeToShortForm('a year ago', true)).toBe('1y ago');
  });

  it('should handle regular time formats', () => {
    expect(formatTimeToShortForm('2 minutes ago')).toBe('2m');
    expect(formatTimeToShortForm('5 hours ago')).toBe('5h');
    expect(formatTimeToShortForm('3 days ago')).toBe('3d');
    expect(formatTimeToShortForm('6 months ago')).toBe('6mo');
    expect(formatTimeToShortForm('2 years ago')).toBe('2y');
  });

  it('should handle regular time formats with "ago" suffix', () => {
    expect(formatTimeToShortForm('2 minutes ago', true)).toBe('2m ago');
    expect(formatTimeToShortForm('5 hours ago', true)).toBe('5h ago');
    expect(formatTimeToShortForm('3 days ago', true)).toBe('3d ago');
    expect(formatTimeToShortForm('6 months ago', true)).toBe('6mo ago');
    expect(formatTimeToShortForm('2 years ago', true)).toBe('2y ago');
  });

  it('should handle time strings with "about/over/almost"', () => {
    expect(formatTimeToShortForm('about 2 minutes ago')).toBe(' 2m');
    expect(formatTimeToShortForm('over 5 hours ago')).toBe(' 5h');
    expect(formatTimeToShortForm('almost 3 days ago')).toBe(' 3d');
  });
});

describe('formatTimeToShortForm in Brazilian Portuguese', () => {
  beforeEach(() => {
    i18n.locale = 'pt_BR';
  });

  it.each([
    ['less than a minute ago', 'agora', 'agora'],
    ['1 minute ago', '1 min', 'há 1 min'],
    ['a minute ago', '1 min', 'há 1 min'],
    ['25 minutes ago', '25 min', 'há 25 min'],
    ['about 1 hour ago', '1 h', 'há 1 h'],
    ['an hour ago', '1 h', 'há 1 h'],
    ['about 5 hours ago', '5 h', 'há 5 h'],
    ['1 day ago', '1 d', 'há 1 d'],
    ['3 days ago', '3 d', 'há 3 d'],
    ['about 1 month ago', '1 mês', 'há 1 mês'],
    ['6 months ago', '6 meses', 'há 6 meses'],
    ['over 1 year ago', '1 ano', 'há 1 ano'],
    ['almost 2 years ago', '2 anos', 'há 2 anos'],
    // The server clock may be ahead of the phone.
    ['in less than a minute', 'agora', 'agora'],
    ['in 1 minute', 'agora', 'agora'],
  ])('%s', (time, short, withAgo) => {
    expect(formatTimeToShortForm(time)).toBe(short);
    expect(formatTimeToShortForm(time, true)).toBe(withAgo);
  });
});

describe('clock and date formats', () => {
  const seconds = (...args: [number, number, number, number, number]) =>
    new Date(...args).getTime() / 1000;
  const night = seconds(2020, 11, 4, 22, 12);
  const midnight = seconds(2020, 11, 4, 0, 5);

  it('keeps the 12-hour clock and English dates in English', () => {
    expect(unixTimestampToReadableTime(night)).toBe('10:12 PM');
    expect(unixTimestampToReadableTime(midnight)).toBe('12:05 AM');
    expect(formatDate(night)).toBe('Dec 04, 2020');
    expect(formatDateTime(night, 'MMM d, h:mm a', 'd MMM, HH:mm')).toBe('Dec 4, 10:12 PM');
  });

  it('uses the 24-hour clock and Portuguese dates in pt_BR', () => {
    i18n.locale = 'pt_BR';
    expect(unixTimestampToReadableTime(night)).toBe('22:12');
    expect(unixTimestampToReadableTime(midnight)).toBe('00:05');
    expect(formatDate(night)).toBe('4 de dez de 2020');
    expect(formatDateTime(night, 'MMM d, h:mm a', 'd MMM, HH:mm')).toBe('4 dez, 22:12');
  });
});
