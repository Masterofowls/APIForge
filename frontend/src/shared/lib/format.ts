import { currentLanguage, type Language } from '../i18n';

const NBSP = '\u00a0';

function createFormats(locale: string, dateStyle: 'short' | 'medium', units: string[]) {
  return {
    integer: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }),
    decimal: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }),
    percent: new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }),
    dateTime: new Intl.DateTimeFormat(locale, { dateStyle, timeStyle: 'medium' }),
    day: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }),
    units,
  };
}

const FORMATS: Record<Language, ReturnType<typeof createFormats>> = {
  en: createFormats('en-US', 'medium', ['ms', 's', 'B', 'KB', 'MB']),
  ru: createFormats('ru-RU', 'short', ['мс', 'с', 'Б', 'КБ', 'МБ']),
};
const current = () => FORMATS[currentLanguage()];

export const formatNumber = (value: number) => current().integer.format(value);
export const formatPercent = (part: number, total: number) =>
  current().percent.format(part / total);
export const formatDateTime = (iso: string) => current().dateTime.format(new Date(iso));

/** Takes a calendar date such as 2026-12-25 and keeps it in the local time zone. */
export const formatDay = (isoDate: string) => current().day.format(new Date(`${isoDate}T00:00:00`));

export function formatDuration(ms: number): string {
  const { integer, decimal, units } = current();
  return ms < 1000
    ? `${integer.format(ms)}${NBSP}${units[0]}`
    : `${decimal.format(ms / 1000)}${NBSP}${units[1]}`;
}

export function formatSize(bytes: number): string {
  const { integer, decimal, units } = current();
  if (bytes < 1024) return `${integer.format(bytes)}${NBSP}${units[2]}`;
  if (bytes < 1024 ** 2) return `${decimal.format(bytes / 1024)}${NBSP}${units[3]}`;
  return `${decimal.format(bytes / 1024 ** 2)}${NBSP}${units[4]}`;
}
