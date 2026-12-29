import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  // The backend accepts requests only from this port.
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    restoreMocks: true,
    // The Intel Mac runner of CI needs more than the default 5 seconds.
    testTimeout: 20_000,
    coverage: {
      thresholds: { statements: 65, branches: 60, functions: 50, lines: 65 },
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/shared/theme/**', 'src/test/**'],
    },
  },
});
