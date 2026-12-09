import { createRoot } from 'react-dom/client';

import { initActiveLocale } from '../../src/i18n';
import { applyStoredTheme } from '../../src/theme';
import '../../src/styles/globals.css';
import { App } from './App';

async function start(): Promise<void> {
  await applyStoredTheme(document.documentElement);
  await initActiveLocale();

  const root = document.getElementById('root');
  if (root === null) {
    throw new Error('Options root element is missing');
  }
  createRoot(root).render(<App />);
}

void start();
