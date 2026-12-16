import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/cli/createUser.ts'],
  format: ['esm'],
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  target: 'node22',
  // `@sptt/shared` ships TypeScript source — bundle it rather than requiring
  // a separate build step for the workspace package.
  noExternal: ['@sptt/shared'],
});
