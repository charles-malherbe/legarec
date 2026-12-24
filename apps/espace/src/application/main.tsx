import '@legarec/tokens/styles.css';
import '@legarec/tokens/tailwind.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { ApplicationPage } from './ApplicationPage';

const container = document.getElementById('root');
if (container)
  createRoot(container).render(
    <StrictMode>
      <BrowserRouter>
        <ApplicationPage />
      </BrowserRouter>
    </StrictMode>,
  );
