import {createRoot} from 'react-dom/client';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import App from './App.tsx';
import {ensureNotificationServiceWorker} from './utils/soundAlerts';
import './index.css';

void ensureNotificationServiceWorker();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
