import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DatabaseSettingsPage } from './database';

vi.mock('../../features/settings/database-settings', () => ({
  DatabaseSettings: () => <div data-testid="database-settings">Database settings</div>,
}));

describe('DatabaseSettingsPage', () => {
  it('wires the route to the database settings feature', () => {
    render(<DatabaseSettingsPage />);

    expect(screen.getByTestId('database-settings')).toBeInTheDocument();
  });
});
