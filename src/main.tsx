import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { LedgerProvider } from './context/LedgerContext.tsx';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <LedgerProvider>
      <App />
    </LedgerProvider>
  </ErrorBoundary>,
);
