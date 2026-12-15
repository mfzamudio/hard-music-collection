import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from './i18n';
import { ThemeProvider } from './theme';
import { CurrencyProvider } from './currency';
import { App } from './App';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <CurrencyProvider>
        <I18nProvider>
          <App />
        </I18nProvider>
      </CurrencyProvider>
    </ThemeProvider>
  </StrictMode>,
);
