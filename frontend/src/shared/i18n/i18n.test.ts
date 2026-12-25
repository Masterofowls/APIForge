import i18next from 'i18next';
import { expect, it, vi } from 'vitest';
import en from './en.json';
import ru from './ru.json';

const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.*'], {
  query: '?raw',
  import: 'default',
  eager: true,
});

it('has a text for every key used in components', () => {
  const missing = Object.entries(sources).flatMap(([path, source]) =>
    Array.from(source.matchAll(/\bt\(\s*'([\w.]+)'/g), (match) => match[1])
      .filter((key) => !i18next.exists(key, { count: 1 }))
      .map((key) => `${path}: ${key}`),
  );
  expect(missing).toEqual([]);
});

it('uses Russian plural forms', () => {
  const text = (count: number) => i18next.t('collections.import_requests', { count });
  expect([text(1), text(3), text(5), text(21)]).toEqual([
    'Добавлен 1 запрос.',
    'Добавлено 3 запроса.',
    'Добавлено 5 запросов.',
    'Добавлен 21 запрос.',
  ]);
});

const keys = (texts: Record<string, Record<string, string>>) => [
  ...new Set(
    Object.entries(texts).flatMap(([section, entries]) =>
      Object.keys(entries).map((key) => `${section}.${key.replace(/_(one|few|many|other)$/, '')}`),
    ),
  ),
];

it('has the same keys in both languages', () => {
  expect(keys(en).sort()).toEqual(keys(ru).sort());
});

it('starts in English and remembers another choice', async () => {
  vi.resetModules();
  const first = await import('./index');
  expect(first.currentLanguage()).toBe('en');
  await first.selectLanguage('ru');
  expect(document.documentElement.lang).toBe('ru');
  vi.resetModules();
  expect((await import('./index')).currentLanguage()).toBe('ru');
});
