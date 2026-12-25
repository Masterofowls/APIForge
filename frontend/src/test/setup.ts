import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import i18next from '../shared/i18n';

beforeEach(async () => {
  await i18next.changeLanguage('ru');
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});
