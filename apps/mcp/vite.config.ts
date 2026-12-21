import { defineConfig } from 'vite';

/**
 * One file that runs alone with plain Node: every dependency is bundled, nothing is installed beside it. Claude Desktop starts
 * it with the Node it ships, hence node22 and no newer syntax.
 */
export default defineConfig({
  // No `.env` is ever read here: the values reach the process when it starts.
  envDir: false,
  build: {
    ssr: true,
    target: 'node22',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    minify: false,
    rollupOptions: { input: { server: 'src/server.ts' }, output: { entryFileNames: '[name].js', format: 'es' } },
  },
  ssr: { target: 'node', noExternal: true },
});
