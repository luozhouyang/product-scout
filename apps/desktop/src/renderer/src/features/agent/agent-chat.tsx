import { useChat } from '@ai-sdk/react';
import { Alert, AlertDescription, AlertTitle } from '@product-intelligence/ui/components/alert';
import { Button } from '@product-intelligence/ui/components/button';
import { Textarea } from '@product-intelligence/ui/components/textarea';
import type { ChatTransport } from 'ai';
import { lastAssistantMessageIsCompleteWithApprovalResponses } from 'ai';
import { CircleAlert, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { IpcChatTransport } from '../../lib/chat-transport';
import { invokeIpc, subscribeIpcEvent } from '../../lib/ipc';
import { MessageParts } from './message-parts';
import type { ToolApprovalResponse } from './tool-call-card';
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

function AgentMessage({
  message,
  onApprovalResponse,
}: {
  message: AgentUIMessage;
  onApprovalResponse: (response: ToolApprovalResponse) => void;
}) {
  return (
    <article className="flex flex-col gap-2 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {roleLabel(message.role)}
      </p>
      <MessageParts message={message} onApprovalResponse={onApprovalResponse} />
    </article>
  );
}

export interface AgentChatProps {
  sessionId: string;
  /**
   * History loaded by the route, applied as the chat's initial state. A late
   * array (loaded after mount, e.g. while `agent.getSession` resolves) is also
   * synced once when the chat is idle, so rendering immediately is supported;
   * mounting after the load or keying by session id remain valid approaches.
   */
  initialMessages?: AgentUIMessage[];
  /**
   * First user message sent automatically once the chat is idle and empty.
   * Used by the new-research route to hand the goal to a freshly created
   * session. A ref guards it so React StrictMode-style double effects cannot
   * submit the same prompt twice.
   */
  initialPrompt?: string;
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
export function AgentChat({
  sessionId,
  initialMessages,
  initialPrompt,
  transport,
}: AgentChatProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  // Synchronous guard: `status`/`sending` only update after a render, so two
  // submits fired in the same tick need a ref to be rejected.
  const sendingRef = useRef(false);
  // `Chat.sendMessage` reports transport failures through `status`/`error`
  // instead of rejecting, so the error callback records them for the composer.
  const sendFailedRef = useRef(false);
  // History sync is applied at most once per (sessionId, initialMessages) pair.
  const appliedHistoryRef = useRef<{
    sessionId: string;
    messages: AgentUIMessage[];
  } | null>(null);
  // The route-supplied prompt is sent exactly once per mount.
  const initialPromptSentRef = useRef(false);

  const ipcTransport = useMemo(
    () =>
      new IpcChatTransport({
        invoke: invokeIpc,
        subscribe: subscribeIpcEvent,
        sessionId,
      }),
    [sessionId],
  );

  const chat = useChat<AgentUIMessage>({
    id: sessionId,
    transport: transport ?? ipcTransport,
    throttle: 50,
    ...(initialMessages === undefined ? {} : { messages: initialMessages }),
    // After the user answers a tool approval, replay the message so the agent
    // can continue. The hook owns the follow-up request; no IPC is hand-rolled.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onError: () => {
      sendFailedRef.current = true;
    },
  });

  const { messages, status, setMessages, sendMessage, addToolApprovalResponse } = chat;

  // `useChat` memoizes its `Chat` on `id` and only reads `messages` at
  // construction. History that arrives after mount on the same id would be
  // dropped, so apply it once the chat is idle. Never overwrite a conversation
  // that already has messages (a live stream or an earlier sync).
  useEffect(() => {
    if (initialMessages === undefined || status !== 'ready' || messages.length > 0) {
      return;
    }

    const applied = appliedHistoryRef.current;
    if (applied?.sessionId === sessionId && applied.messages === initialMessages) {
      return;
    }

    appliedHistoryRef.current = { sessionId, messages: initialMessages };
    setMessages(initialMessages);
  }, [initialMessages, messages.length, sessionId, setMessages, status]);

  // Send the route's initial prompt once the chat is ready and empty. Waiting
  // for `ready` also lets an `initialMessages` array (if any) load first so a
  // resumed conversation is never overwritten by a new prompt.
  useEffect(() => {
    if (initialPrompt === undefined || initialPromptSentRef.current) {
      return;
    }
    const text = initialPrompt.trim();
    if (text === '' || status !== 'ready' || messages.length > 0) {
      return;
    }

    initialPromptSentRef.current = true;
    sendFailedRef.current = false;
    void sendMessage({ text }).catch(() => {
      // The hook surfaces transport failures through `error`; nothing to do.
    });
  }, [initialPrompt, messages.length, sendMessage, status]);

  const handleApprovalResponse = (response: ToolApprovalResponse): void => {
    // The hook updates the message part and, with
    // `sendAutomaticallyWhen`, issues the follow-up request itself.
    void Promise.resolve(addToolApprovalResponse(response)).catch(() => {
      // Errors surface through the chat's `error` state.
    });
  };

  const busy = status === 'submitted' || status === 'streaming';

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const text = input.trim();
    if (text === '' || busy || sendingRef.current) {
      return;
    }

    sendingRef.current = true;
    setSending(true);
    sendFailedRef.current = false;

    // Keep the composer text while the request is in flight; it is cleared
    // only once the exchange succeeds and restored/kept when it fails.
    void chat
      .sendMessage({ text })
      .then(() => {
        if (sendFailedRef.current) {
          setInput((current) => (current === '' ? text : current));
        } else {
          setInput('');
        }
      })
      .catch(() => {
        setInput((current) => (current === '' ? text : current));
      })
      .finally(() => {
        sendingRef.current = false;
        setSending(false);
      });
  };

  return (
    <section className="flex flex-col gap-4" aria-label="Agent conversation">
      <div className="flex flex-col gap-3" role="log" aria-label="Conversation">
        {messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No messages yet. Describe the opportunity you want researched to start the agent.
          </p>
        ) : (
          messages.map((message) => (
            <AgentMessage
              key={message.id}
              message={message}
              onApprovalResponse={handleApprovalResponse}
            />
          ))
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
          disabled={busy || sending}
          onChange={(event) => {
            setInput(event.target.value);
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-xs text-muted-foreground">
            {statusHint(status)}
          </p>
          <div className="flex items-center gap-2">
            {busy ? (
              <Button type="button" variant="outline" size="sm" onClick={() => chat.stop()}>
                <Square aria-hidden="true" />
                Stop
              </Button>
            ) : null}
            <Button type="submit" size="sm" disabled={busy || sending || input.trim() === ''}>
              Send
            </Button>
          </div>
        </div>
      </form>
    </section>
  );
}
