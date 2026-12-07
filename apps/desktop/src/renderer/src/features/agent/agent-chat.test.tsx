import { render, screen } from '@testing-library/react';
import type { ChatTransport, UIMessageChunk } from 'ai';
import { describe, expect, it } from 'vitest';

import { AgentChat } from './agent-chat';
import { MessageParts } from './message-parts';
import { PlanTimeline } from './plan-timeline';
import { ToolCallCard } from './tool-call-card';
import type { AgentUIMessage } from './types';

function emptyTransport(): ChatTransport<AgentUIMessage> {
  return {
    sendMessages: async () =>
      new ReadableStream<UIMessageChunk>({
        start: (controller) => {
          controller.close();
        },
      }),
    reconnectToStream: async () => null,
  };
}

describe('MessageParts', () => {
  it('renders text, tool calls and plan data', () => {
    render(
      <MessageParts
        message={{
          id: 'm1',
          role: 'assistant',
          parts: [
            { type: 'text', text: 'Here is the plan.' },
            {
              type: 'tool-search_marketplace_products',
              toolCallId: 'c1',
              state: 'output-available',
              input: { query: 'wall art' },
              output: { items: 3 },
            },
            {
              type: 'data-plan',
              id: 'p1',
              data: {
                planId: 'plan-1',
                steps: [{ id: 's1', name: 'Search Etsy', tool: 'search_marketplace_products' }],
              },
            },
          ],
        }}
      />,
    );

    expect(screen.getByText('Here is the plan.')).toBeInTheDocument();
    // The tool name appears both on the tool card and in the plan step.
    expect(screen.getAllByText('search_marketplace_products').length).toBeGreaterThan(0);
    expect(screen.getByText('Search Etsy')).toBeInTheDocument();
  });

  it('renders reasoning, evidence and source links', () => {
    render(
      <MessageParts
        message={{
          id: 'm2',
          role: 'assistant',
          parts: [
            { type: 'reasoning', id: 'r1', text: 'Checking demand first.' },
            {
              type: 'data-evidence',
              id: 'e1',
              data: { ids: ['ev-1', 'ev-2'], summary: 'Two listings corroborate demand.' },
            },
            {
              type: 'source-url',
              sourceId: 'src-1',
              url: 'https://example.com/listing',
              title: 'Example listing',
            },
            { type: 'step-start' },
          ],
        }}
      />,
    );

    expect(screen.getByText('Checking demand first.')).toBeInTheDocument();
    expect(screen.getByText('Two listings corroborate demand.')).toBeInTheDocument();
    expect(screen.getByText('ev-1')).toBeInTheDocument();
    expect(screen.getByText('ev-2')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Example listing' })).toHaveAttribute(
      'href',
      'https://example.com/listing',
    );
  });
});

describe('ToolCallCard', () => {
  it('renders the error text for output-error parts', () => {
    render(
      <ToolCallCard
        part={{
          type: 'tool-search_marketplace_products',
          toolCallId: 'c2',
          state: 'output-error',
          input: { query: 'wall art' },
          errorText: 'Connector unavailable',
        }}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Connector unavailable');
    expect(screen.getByText('output-error')).toBeInTheDocument();
  });

  it('announces approval-requested tool calls without approval actions', () => {
    render(
      <ToolCallCard
        part={{
          type: 'tool-open_listing',
          toolCallId: 'c3',
          state: 'approval-requested',
          input: { listingId: '123' },
          approval: { id: 'approval-1', requestReason: 'Opens an external page' },
        }}
      />,
    );

    expect(screen.getByText('Approval required')).toBeInTheDocument();
    expect(screen.getByText('Opens an external page')).toBeInTheDocument();
  });
});

describe('PlanTimeline', () => {
  it('renders step names, tools and statuses', () => {
    render(
      <PlanTimeline
        plan={{
          planId: 'plan-2',
          steps: [
            { id: 's1', name: 'Search Etsy', tool: 'search_marketplace_products' },
            {
              id: 's2',
              name: 'Score listings',
              tool: 'score_opportunities',
              status: 'completed',
            },
          ],
        }}
      />,
    );

    expect(screen.getByText('Search Etsy')).toBeInTheDocument();
    expect(screen.getByText('Score listings')).toBeInTheDocument();
    expect(screen.getByText('pending')).toBeInTheDocument();
    expect(screen.getByText('completed')).toBeInTheDocument();
  });
});

describe('AgentChat', () => {
  it('renders initial history messages without sending a request', () => {
    const initialMessages: AgentUIMessage[] = [
      {
        id: 'history-user',
        role: 'user',
        parts: [{ type: 'text', text: 'Research wall art on Etsy.' }],
      },
      {
        id: 'history-assistant',
        role: 'assistant',
        parts: [{ type: 'text', text: 'I will start with a marketplace search.' }],
      },
    ];

    render(
      <AgentChat
        sessionId="session-1"
        initialMessages={initialMessages}
        transport={emptyTransport()}
      />,
    );

    expect(screen.getByText('Research wall art on Etsy.')).toBeInTheDocument();
    expect(screen.getByText('I will start with a marketplace search.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
  });
});
