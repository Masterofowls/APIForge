import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The components in ui/ are tested with React.
  plugins: [react()],
  test: {
    name: 'shared',
    exclude: ['frontend/**', 'backend/**', 'native/**', '**/node_modules/**'],
    environment: 'jsdom',
    setupFiles: './vitest.setup.ts',
    restoreMocks: true,
    coverage: {
      include: [
        'ui/src/**',
        'scripts/config.mjs',
        'scripts/manifest.mjs',
        'scripts/check-backend.mjs',
        'scripts/size.mjs',
        'desktop/inject/**',
      ],
      exclude: ['**/*.css', '**/*.json', '**/*.test.*'],
      thresholds: { lines: 85, branches: 75, functions: 80, statements: 85 },
    },
  },
});
