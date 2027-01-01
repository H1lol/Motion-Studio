import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';
import './atelier.css';
import './mobile-panels.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

// Hand over from the static splash in index.html once React has painted.
// The short delay keeps the brand visible on fast devices and blocks a flash.
const splash = document.getElementById('ms-splash');
if (splash) {
  const dismiss = () => {
    splash.classList.add('is-done');
    window.setTimeout(() => splash.remove(), 280);
  };
  window.requestAnimationFrame(() => {
    window.setTimeout(dismiss, 520);
  });
}
