import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SkillsSettingsPage } from './skills';

const LISTED_SKILL = {
  id: 'builtin:agent-skills:product-research',
  name: 'Product research',
  description: 'Structured product research workflow.',
  version: '1.0.0',
  tools: [],
  source: 'builtin' as const,
  enabled: true,
  warnings: [],
  editable: false as const,
};

vi.mock('../../lib/ipc', async () => {
  const actual = await vi.importActual<typeof import('../../lib/ipc')>('../../lib/ipc');
  return {
    ...actual,
    invokeIpc: vi.fn((channel: string) => {
      if (channel === 'skills.list' || channel === 'skills.refresh') {
        return Promise.resolve([{ ...LISTED_SKILL }]);
      }
      return Promise.resolve(undefined);
    }),
  };
});

function createWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

describe('SkillsSettingsPage', () => {
  it('lists skills with their source badge and a toggle', async () => {
    render(<SkillsSettingsPage />, { wrapper: createWrapper() });

    expect(await screen.findByText('Product research')).toBeInTheDocument();
    expect(screen.getByText('内置')).toBeInTheDocument();
    expect(screen.getAllByRole('switch').length).toBeGreaterThan(0);
  });
});
