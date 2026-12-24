import { earlyDisplay } from '@legarec/tokens/vite-display.ts';
import { siteIcons } from '@legarec/tokens/vite-icons.ts';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { FEATURES, unknownFeatures } from './src/app/features.ts';

export default defineConfig({
  plugins: [
    react(),
    // The shadcn/ui components of packages/ui (19/12/2026), themed by tokens.css.
    tailwindcss(),
    earlyDisplay(),
    siteIcons('Legarec · Espace'),
    {
      // A part of the portal named wrongly in `VITE_FEATURES` would stay greyed without a word: the build stops instead.
      name: 'legarec-features',
      configResolved({ env }) {
        const unknown = unknownFeatures(env.VITE_FEATURES as string | undefined);
        if (unknown.length > 0) throw new Error(`VITE_FEATURES: unknown ${unknown.join(', ')} (known: ${FEATURES.join(', ')})`);
      },
    },
  ],
  // public/ only holds the simulated API worker: it never ships.
  // application.html: the page of the Android application, alone at application.legarec.fr (24/12/2026).
  build: { copyPublicDir: false, rolldownOptions: { input: ['index.html', 'application.html'] } },
  // Development: what the simulations let through (`VITE_API`) goes to the API of this machine, under the same origin.
  server: { proxy: { '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? 3000}`, rewrite: (path) => path.replace(/^\/api(?=\/)/u, '/staff') } } },
});
