import { defineConfig } from 'vite';

/** Two programs from the same code: the HTTP service and its command line. The dependencies stay outside, installed beside. */
export default defineConfig({
  // No `.env` is ever read here: the values reach the process when it starts.
  envDir: false,
  build: {
    ssr: true,
    target: 'node26',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: { input: { main: 'src/main.ts', cli: 'src/cli.ts' } },
  },
  ssr: { noExternal: [/^@legarec\//u] },
});
