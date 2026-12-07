import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Button } from './button';

describe('Button', () => {
  it('renders the default variant', () => {
    render(<Button>Run research</Button>);
    expect(screen.getByRole('button', { name: 'Run research' })).toBeInTheDocument();
  });

  it('handles clicks', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();

    render(<Button onClick={onClick}>Run research</Button>);
    await user.click(screen.getByRole('button', { name: 'Run research' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
