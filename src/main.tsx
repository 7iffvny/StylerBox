import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// The fonts are the app's own files, so opening never waits on another site and works offline.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-700.css';
import '@fontsource/cormorant-garamond/latin-500-italic.css';
import './styles.css';
import App from './App';
import { AccountGate } from './components/AccountGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FramedNotice } from './components/FramedNotice';
import { isFramed } from './lib/framed';
import { keepForOffline } from './lib/offlineFiles';
import { resumeReports } from './lib/selfReport';
import { reloadOnStaleBuild } from './lib/staleBuild';

// A deploy replaces the files an open tab loads later; reload instead of breaking.
reloadOnStaleBuild();
// Only when it was turned on in Settings.
resumeReports();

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
    navigator.serviceWorker
      .register('./sw.js')
      .then(() => keepForOffline())
      .catch(() => {});
  });
}
