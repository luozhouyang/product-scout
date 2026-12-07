import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { RootLayout } from './__root';

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
});

describe('RootLayout', () => {
  it('renders a single main landmark around routed content', () => {
    render(
      <RootLayout path="/dashboard">
        <p>route content</p>
      </RootLayout>,
    );

    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByText('route content')).toBeInTheDocument();
  });
});
