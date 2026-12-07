import type { AgentEvent } from '@product-intelligence/contracts';

export interface MapStreamOptions {
  sessionId: string;
  messageId: string;
}

function errorText(value: unknown, fallback: string): string {
  if (value === undefined || value === null) return fallback;
  const text = value instanceof Error ? value.message : String(value);
  return text.length > 0 ? text : fallback;
}

/**
 * Maps the AI SDK `fullStream` parts of a `ToolLoopAgent` run onto the shared
 * `AgentEvent` contract.
 *
 * Exactly one terminal event is emitted: `completed` when the stream finishes
 * cleanly, `failed` when the model stream errors or any tool call errors. A
 * stream that ends without a `finish` part still gets one terminal event.
 */
export async function* mapStreamToAgentEvents(
  stream: AsyncIterable<unknown>,
  options: MapStreamOptions,
): AsyncGenerator<AgentEvent> {
  let terminal = false;
  let failure: string | undefined;

  for await (const raw of stream) {
    const part = raw as Record<string, unknown>;
    switch (part.type) {
      case 'text-delta':
        yield {
          type: 'message.delta',
          sessionId: options.sessionId,
          messageId: options.messageId,
          delta: String(part.text ?? part.delta ?? ''),
        };
        break;
      case 'tool-call':
        yield {
          type: 'tool.called',
          sessionId: options.sessionId,
          toolCallId: String(part.toolCallId),
          tool: String(part.toolName),
          input: part.input,
        };
        break;
      case 'tool-result':
        yield {
          type: 'tool.result',
          sessionId: options.sessionId,
          toolCallId: String(part.toolCallId),
          output: part.output,
        };
        break;
      case 'tool-error':
        failure = String(part.error ?? 'tool failed');
        yield {
          type: 'tool.result',
          sessionId: options.sessionId,
          toolCallId: String(part.toolCallId),
          error: failure,
        };
        break;
      case 'error':
        if (terminal) break;
        terminal = true;
        failure = errorText(part.error, 'model stream failed');
        yield {
          type: 'failed',
          sessionId: options.sessionId,
          error: failure,
        };
        break;
      case 'finish':
        if (!terminal) {
          terminal = true;
          if (failure === undefined) {
            yield { type: 'completed', sessionId: options.sessionId };
          } else {
            yield { type: 'failed', sessionId: options.sessionId, error: failure };
          }
        }
        break;
    }
  }

  if (!terminal) {
    yield failure === undefined
      ? { type: 'completed', sessionId: options.sessionId }
      : {
          type: 'failed',
          sessionId: options.sessionId,
          error: 'model stream ended after an error',
        };
  }
}
