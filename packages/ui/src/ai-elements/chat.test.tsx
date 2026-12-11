import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Chat, ChatMessage } from './chat.tsx';

describe('Chat', () => {
  it('renders a user turn and an assistant reply', () => {
    render(
      <Chat>
        <ChatMessage role="user">Find wall art niches</ChatMessage>
        <ChatMessage role="assistant">Three niches found.</ChatMessage>
      </Chat>,
    );
    expect(screen.getByText('Find wall art niches')).toBeInTheDocument();
    expect(screen.getByText('Three niches found.')).toBeInTheDocument();
  });
});
