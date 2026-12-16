import arIQ from './locales/ar-IQ.json';

/** The only locale in version 1. More dialects are added as new locale files, not code. */
export const LOCALE = 'ar-IQ';
/** Baghdad time is the default for every date the user sees. */
export const TIME_ZONE = 'Asia/Baghdad';
/**
 * One digit style everywhere in the UI. Western digits (0-9) were chosen because codes,
 * phone numbers and prices are usually written with them in Iraq.
 */
export const NUMBERING_SYSTEM = 'latn';

const INTL_LOCALE = `${LOCALE}-u-nu-${NUMBERING_SYSTEM}`;

type Messages = typeof arIQ;

type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Leaves<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Every key that exists in the strings file, checked at compile time. */
export type MessageKey = Leaves<Messages>;

export type MessageParams = Record<string, string | number>;

const numberFormat = new Intl.NumberFormat(INTL_LOCALE);
const dateFormat = new Intl.DateTimeFormat(INTL_LOCALE, {
  dateStyle: 'long',
  timeZone: TIME_ZONE,
});
const dateTimeFormat = new Intl.DateTimeFormat(INTL_LOCALE, {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: TIME_ZONE,
});
const timeFormat = new Intl.DateTimeFormat(INTL_LOCALE, {
  timeStyle: 'short',
  timeZone: TIME_ZONE,
});
const dayFormat = new Intl.DateTimeFormat(INTL_LOCALE, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: TIME_ZONE,
});

export function formatNumber(value: number): string {
  return numberFormat.format(value);
}

export function formatDate(value: Date | number): string {
  return dateFormat.format(value);
}

export function formatDateTime(value: Date | number): string {
  return dateTimeFormat.format(value);
}

/** The time of day in Baghdad, like 7:12 م. */
export function formatTime(value: Date | number): string {
  return timeFormat.format(value);
}

/** A day with its name, like الأربعاء 16 كانون الأول. Takes a moment, or a day as YYYY-MM-DD. */
export function formatDayLong(value: Date | number | string): string {
  // Noon in Baghdad, so the day never slips to the one before or after.
  const at = typeof value === 'string' ? Date.parse(`${value}T12:00:00+03:00`) : value;
  return dayFormat.format(at);
}

function lookup(key: string): string | undefined {
  let node: unknown = arIQ;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null || !(part in node)) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : undefined;
}

/**
 * Returns the Arabic text for a key. `{name}` placeholders are filled from params;
 * numbers are written with the app's digit style.
 */
export function t(key: MessageKey, params?: MessageParams): string {
  const template = lookup(key);
  if (template === undefined) {
    throw new Error(`Missing translation key: ${key}`);
  }
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    if (value === undefined) return match;
    return typeof value === 'number' ? formatNumber(value) : value;
  });
}

/** Lets callers check a key that comes from data (for example an API error code). */
export function hasMessage(key: string): key is MessageKey {
  return lookup(key) !== undefined;
}

export const messages: Messages = arIQ;
