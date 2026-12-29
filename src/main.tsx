import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import App from './App';
import { AccountGate } from './components/AccountGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FramedNotice } from './components/FramedNotice';
import { isFramed } from './lib/framed';
import { reloadOnStaleBuild } from './lib/staleBuild';

// A deploy replaces the files an open tab loads later; reload instead of breaking.
reloadOnStaleBuild();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {isFramed() ? (
        <FramedNotice />
      ) : (
        <AccountGate>
          <App />
        </AccountGate>
      )}
    </ErrorBoundary>
  </StrictMode>
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
