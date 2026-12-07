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
 * cleanly, `cancelled` when the run is aborted, `failed` when the model stream
 * errors or any tool call errors. A stream that ends without a `finish` part is
 * treated as a failure (a silent success would be persisted as a completed run).
 */
export async function* mapStreamToAgentEvents(
  stream: AsyncIterable<unknown>,
  options: MapStreamOptions,
): AsyncGenerator<AgentEvent> {
  let terminal = false;
  let failure: string | undefined;
  const preliminaryResults = new Set<string>();

  try {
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
        case 'tool-result': {
          const toolCallId = String(part.toolCallId);
          if (part.preliminary === true) {
            if (preliminaryResults.has(toolCallId)) break;
            preliminaryResults.add(toolCallId);
          }
          yield {
            type: 'tool.result',
            sessionId: options.sessionId,
            toolCallId,
            output: part.output,
          };
          break;
        }
        case 'tool-error':
          failure = errorText(part.error, 'tool failed');
          yield {
            type: 'tool.result',
            sessionId: options.sessionId,
            toolCallId: String(part.toolCallId),
            error: failure,
          };
          break;
        case 'abort':
          if (terminal) break;
          terminal = true;
          yield { type: 'cancelled', sessionId: options.sessionId };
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
  } catch (error) {
    if (!terminal) {
      terminal = true;
      yield {
        type: 'failed',
        sessionId: options.sessionId,
        error: errorText(error, 'model stream failed'),
      };
    }
  }

  if (!terminal) {
    yield {
      type: 'failed',
      sessionId: options.sessionId,
      error: 'model stream ended without finish',
    };
  }
}
