import '@legarec/tokens/styles.css';
import '@legarec/tokens/tailwind.css';
import { setCentsSeparator } from '@legarec/contracts';
import { onCentsSeparator } from '@legarec/platform';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App, loadPageAt } from './app/App';

async function start() {
  // « Séparateur des centimes » of the firm (14/12/2026), as the API tells it with each answer.
  onCentsSeparator(setCentsSeparator);
  // Simulated data in development only; production builds call the API.
  if (import.meta.env.DEV) {
    const { worker } = await import('./mocks/browser');
    await worker.start({ onUnhandledFrame: 'bypass', quiet: true });
  }
  void loadPageAt(window.location.pathname);
  const container = document.getElementById('root');
  if (container)
    createRoot(container).render(
      <StrictMode>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </StrictMode>,
    );
}

void start();
