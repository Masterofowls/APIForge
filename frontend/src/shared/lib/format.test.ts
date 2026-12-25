import i18next from 'i18next';
import { expect, it } from 'vitest';
import { formatDay, formatDuration, formatSize } from './format';

it('formats durations, sizes and calendar days in Russian', () => {
  expect(formatDuration(120.4)).toBe('120\u00a0мс');
  expect(formatDuration(1530)).toBe('1,5\u00a0с');
  expect(formatSize(512)).toBe('512\u00a0Б');
  expect(formatSize(1536)).toBe('1,5\u00a0КБ');
  expect(formatDay('2026-12-25')).toMatch(/^25\sдек/);
});

it('follows the interface language', async () => {
  await i18next.changeLanguage('en');
  expect(formatDuration(1530)).toBe('1.5\u00a0s');
  expect(formatSize(1536)).toBe('1.5\u00a0KB');
  expect(formatDay('2026-12-25')).toBe('Dec 25');
});
