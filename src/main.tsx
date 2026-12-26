import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import 'leaflet/dist/leaflet.css';
import './index.css';
import { registerServiceWorker } from './services/offline';

const JugnuExplorerPage = React.lazy(() => import('./pages/JugnuExplorerPage'));

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in document');
}

const isJugnuRoute =
  typeof window !== 'undefined' &&
  (window.location.pathname === '/jugnu' || window.location.pathname.startsWith('/jugnu/'));

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    {isJugnuRoute ? (
      <Suspense fallback={<div style={{ padding: 32, color: '#a1a1aa', fontFamily: 'system-ui, sans-serif' }}>Loading Jugnu 3D concept explorer…</div>}>
        <JugnuExplorerPage />
      </Suspense>
    ) : (
      <AuthProvider>
        <App />
      </AuthProvider>
    )}
  </React.StrictMode>
);

if (!isJugnuRoute) {
  registerServiceWorker();
}
