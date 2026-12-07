import { createRoot } from 'react-dom/client';

import '../../src/styles/globals.css';
import { App } from './App';

const root = document.getElementById('root');
if (root === null) {
  throw new Error('Options root element is missing');
}

createRoot(root).render(<App />);
