import { fileURLToPath } from 'node:url';
import { earlyDisplay } from '@legarec/tokens/vite-display.ts';
import { mediaKitIcon } from '@legarec/tokens/vite-icons.ts';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The parts of the portal ready in production, as docker-compose.yml gives them to espace.legarec.fr.
process.env.VITE_FEATURES ??= 'emails,mailboxes,sms,calls,letters,document-sending,template-tests,enrichment';

export default defineConfig({
  plugins: [react(), tailwindcss(), earlyDisplay(), mediaKitIcon()],
  // The simulated API of the portal, for the development server only.
  publicDir: fileURLToPath(new URL('../espace/public', import.meta.url)),
  // The engines of the systems: Edge WebView2, and WebKit from macOS 12.
  build: { copyPublicDir: false, target: ['chrome120', 'safari15.4'] },
  server: { port: 5176, strictPort: true },
});
