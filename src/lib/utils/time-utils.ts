import i18next from 'i18next';

export const getFormattedTimeAgo = (unixTimestamp: number | undefined): string => {
  if (!unixTimestamp || isNaN(unixTimestamp)) {
    return '-';
  }

  const currentTime = Date.now() / 1000;
  const timeDifference = currentTime - unixTimestamp;
  const t = i18next.t;

  if (timeDifference < 120) {
    return t('time_1_minute_ago');
  }
  if (timeDifference < 3600) {
    return t('time_x_minutes_ago', { count: Math.floor(timeDifference / 60) });
  }
  if (timeDifference < 7200) {
    return t('time_1_hour_ago');
  }
  if (timeDifference < 86400) {
    return t('time_x_hours_ago', { count: Math.floor(timeDifference / 3600) });
  }
  if (timeDifference < 172800) {
    return t('time_1_day_ago');
  }
  if (timeDifference < 2592000) {
    return t('time_x_days_ago', { count: Math.floor(timeDifference / 86400) });
  }
  if (timeDifference < 5184000) {
    return t('time_1_month_ago');
  }
  if (timeDifference < 31104000) {
    return t('time_x_months_ago', { count: Math.floor(timeDifference / 2592000) });
  }
  if (timeDifference < 62208000) {
    return t('time_1_year_ago');
  }
  return t('time_x_years_ago', { count: Math.floor(timeDifference / 31104000) });
};

const shortRelativeTimeFormats = new Map<string, Intl.RelativeTimeFormat>();

const getShortRelativeTimeFormat = (locale: string, numeric: 'always' | 'auto', style: 'short' | 'narrow') => {
  const key = `${locale}:${numeric}:${style}`;
  let format = shortRelativeTimeFormats.get(key);
  if (!format) {
    format = new Intl.RelativeTimeFormat(locale, { style, numeric });
    shortRelativeTimeFormats.set(key, format);
  }
  return format;
};

/**
 * How long ago, in the locale's short form, as reddit.com's feeds show it: "now", "30 min. ago", "9 hr. ago", "5 days ago".
 * The narrow form is its post page's: "30m ago", "5h ago", "4d ago".
 */
export const getShortTimeAgo = (unixTimestamp: number | undefined, locale: string, style: 'short' | 'narrow' = 'short'): string => {
  if (!unixTimestamp || isNaN(unixTimestamp)) {
    return '-';
  }
  const timeDifference = Date.now() / 1000 - unixTimestamp;
  if (timeDifference < 60) {
    return getShortRelativeTimeFormat(locale, 'auto', style).format(0, 'second');
  }
  // always numeric, so it counts days and months instead of saying "yesterday" or "last month"
  const format = getShortRelativeTimeFormat(locale, 'always', style);
  if (timeDifference < 3600) {
    return format.format(-Math.floor(timeDifference / 60), 'minute');
  }
  if (timeDifference < 86400) {
    return format.format(-Math.floor(timeDifference / 3600), 'hour');
  }
  if (timeDifference < 2592000) {
    return format.format(-Math.floor(timeDifference / 86400), 'day');
  }
  if (timeDifference < 31104000) {
    return format.format(-Math.floor(timeDifference / 2592000), 'month');
  }
  return format.format(-Math.floor(timeDifference / 31104000), 'year');
};

export const getFormattedTimeDuration = (unixTimestamp: number | undefined): string => {
  if (!unixTimestamp || isNaN(unixTimestamp)) {
    return '-';
  }
  const currentTime = Date.now() / 1000;
  const timeDifference = currentTime - unixTimestamp;
  const t = i18next.t;

  if (timeDifference < 120) {
    return t('time_1_minute');
  }
  if (timeDifference < 3600) {
    return t('time_x_minutes', { count: Math.floor(timeDifference / 60) });
  }
  if (timeDifference < 7200) {
    return t('time_1_hour');
  }
  if (timeDifference < 86400) {
    return t('time_x_hours', { count: Math.floor(timeDifference / 3600) });
  }
  if (timeDifference < 172800) {
    return t('time_1_day');
  }
  if (timeDifference < 2592000) {
    return t('time_x_days', { count: Math.floor(timeDifference / 86400) });
  }
  if (timeDifference < 5184000) {
    return t('time_1_month');
  }
  if (timeDifference < 31104000) {
    return t('time_x_months', { count: Math.floor(timeDifference / 2592000) });
  }
  if (timeDifference < 62208000) {
    return t('time_1_year');
  }
  return t('time_x_years', { count: Math.floor(timeDifference / 31104000) });
};

export const getFormattedDate = (unixTimestamp: number | undefined, locale: string): string => {
  if (!unixTimestamp || isNaN(unixTimestamp)) {
    return '-';
  }
  const date = new Date(unixTimestamp * 1000);
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
};

export const formatLocalizedUTCTimestamp = (unixTimestamp: number | undefined, locale: string): string => {
  if (!unixTimestamp || isNaN(unixTimestamp)) {
    return '-';
  }
  const date = new Date(unixTimestamp * 1000);
  return (
    new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'UTC',
      hour12: false,
    })
      .format(date)
      .replace(/,/g, '') + ' UTC'
  );
};
