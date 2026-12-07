import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';

import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Testing Library only auto-registers cleanup when Vitest globals are enabled,
// and this repo imports test APIs explicitly.
afterEach(() => {
  cleanup();
});
