import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// WebHID needs a secure context; http://localhost counts as one, so the dev server works as is.
export default defineConfig({
  plugins: [react()],
  server: { port: 5175, strictPort: true, host: 'localhost' },
  preview: { port: 5175, strictPort: true, host: 'localhost' },
  // A local single-page tool: one ~500 kB bundle is fine, so the size warning starts higher.
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 800 },
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
