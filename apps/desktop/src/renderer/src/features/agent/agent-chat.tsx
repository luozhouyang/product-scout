import { useChat } from '@ai-sdk/react';
import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { Button } from '@product-intelligence/ui/components/button';
import { Textarea } from '@product-intelligence/ui/components/textarea';
import type { ChatTransport } from 'ai';
import { CircleAlert, Square } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';

import { IpcChatTransport } from '../../lib/chat-transport';
import { invokeIpc, subscribeIpcEvent } from '../../lib/ipc';
import { MessageParts } from './message-parts';
import type { AgentUIMessage } from './types';

function statusHint(status: string): string {
  switch (status) {
    case 'submitted':
      return 'Thinking…';
    case 'streaming':
      return 'Responding…';
    default:
      return 'The agent runs locally and streams its progress here.';
  }
}

function roleLabel(role: AgentUIMessage['role']): string {
  switch (role) {
    case 'user':
      return 'You';
    case 'assistant':
      return 'Assistant';
    case 'system':
      return 'System';
  }
}

function AgentMessage({ message }: { message: AgentUIMessage }) {
  return (
    <article className="flex flex-col gap-2 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {roleLabel(message.role)}
      </p>
      <MessageParts message={message} />
    </article>
  );
}

export interface AgentChatProps {
  sessionId: string;
  /** History loaded by the route, applied as the chat's initial state. */
  initialMessages?: AgentUIMessage[];
  /**
   * Optional transport override. Routes use the IPC transport; tests and
   * Storybook-style harnesses can pass a local fake without touching the
   * bridge.
   */
  transport?: ChatTransport<AgentUIMessage>;
}

/**
 * Streaming research conversation for one agent session. The chat stream is
 * multiplexed through the desktop IPC bridge; message rendering delegates to
 * `MessageParts` so tool calls and plan/evidence data parts share one layout.
 */
export function AgentChat({ sessionId, initialMessages, transport }: AgentChatProps) {
  const [input, setInput] = useState('');

  const ipcTransport = useMemo(
    () =>
      new IpcChatTransport({
        invoke: invokeIpc,
        subscribe: subscribeIpcEvent,
        sessionId,
      }),
    [sessionId],
  );

  // `ChatInit.messages` is the supported initial-history option in ai@7.1.1;
  // `useChat` builds its `Chat` from it, so no syncing effect is needed.
  const chat = useChat<AgentUIMessage>({
    id: sessionId,
    transport: transport ?? ipcTransport,
    throttle: 50,
    ...(initialMessages === undefined ? {} : { messages: initialMessages }),
  });

  const busy = chat.status === 'submitted' || chat.status === 'streaming';

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = input.trim();
    if (text === '' || busy) {
      return;
    }
    setInput('');
    void chat.sendMessage({ text });
  };

  return (
    <section className="flex flex-col gap-4" aria-label="Agent conversation">
      <div className="flex flex-col gap-3" role="log" aria-label="Conversation">
        {chat.messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No messages yet. Describe the opportunity you want researched to start the agent.
          </p>
        ) : (
          chat.messages.map((message) => <AgentMessage key={message.id} message={message} />)
        )}
      </div>

      {chat.error === undefined ? null : (
        <Alert variant="destructive">
          <CircleAlert />
          <AlertTitle>Agent request failed</AlertTitle>
          <AlertDescription>
            {chat.error.message === '' ? 'The assistant request failed.' : chat.error.message}
          </AlertDescription>
        </Alert>
      )}

      <form
        className="flex flex-col gap-2 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
        onSubmit={submit}
      >
        <Textarea
          aria-label="Message"
          placeholder="Describe the product opportunity to research…"
          value={input}
          disabled={busy}
          onChange={(event) => {
            setInput(event.target.value);
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{statusHint(chat.status)}</p>
          <div className="flex items-center gap-2">
            {busy ? (
              <Button type="button" variant="outline" size="sm" onClick={() => chat.stop()}>
                <Square aria-hidden="true" />
                Stop
              </Button>
            ) : null}
            <Button type="submit" size="sm" disabled={busy || input.trim() === ''}>
              Send
            </Button>
          </div>
        </div>
      </form>
    </section>
  );
}
