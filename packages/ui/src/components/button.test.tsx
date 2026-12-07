import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Button } from './button';

describe('Button', () => {
  it('renders the default variant', () => {
    render(<Button>Run research</Button>);
    expect(screen.getByRole('button', { name: 'Run research' })).toBeInTheDocument();
  });
});
