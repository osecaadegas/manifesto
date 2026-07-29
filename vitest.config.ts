import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const resolvePkg = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  // The React plugin applies the automatic JSX runtime to .tsx files in the
  // workspace packages as well as the app.
  plugins: [react()],
  resolve: {
    alias: {
      '@manifesto/types': resolvePkg('./packages/types/src/index.ts'),
      '@manifesto/domain/sql': resolvePkg('./packages/domain/src/sql/index.ts'),
      '@manifesto/domain': resolvePkg('./packages/domain/src/index.ts'),
      '@manifesto/ui': resolvePkg('./packages/ui/src/index.ts'),
      '@manifesto/config': resolvePkg('./packages/config/src/index.ts'),
    },
  },
  test: {
    globals: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    projects: [
      {
        extends: true,
        test: {
          name: 'domain',
          environment: 'node',
          include: ['packages/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'web',
          environment: 'jsdom',
          setupFiles: ['./apps/web/src/test/setup.ts'],
          include: ['apps/web/src/**/*.test.{ts,tsx}'],
        },
      },
    ],
  },
});
