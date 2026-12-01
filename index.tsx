
import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import './src/index.css';
import './src/i18n';
import App from './App';
import { queryClient } from './lib/queryClient';
import { ensureFreshClientWithoutPwaCache } from './src/purgeLegacyPwaCaches';
// jjl
async function bootstrap() {
  await ensureFreshClientWithoutPwaCache();

  const rootElement = document.getElementById('root');
  if (!rootElement) {
    throw new Error('Could not find root element to mount to');
  }

  const root = ReactDOM.createRoot(rootElement);
  root.render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </React.StrictMode>,
  );
}

void bootstrap();
