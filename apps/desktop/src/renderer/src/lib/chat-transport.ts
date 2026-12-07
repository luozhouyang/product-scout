import type {
  AgentChatCancelInput,
  AgentChatReconnectInput,
  AgentChatReconnectOutput,
  AgentChatStartInput,
  AgentStreamEvent,
} from '@product-intelligence/contracts';
import type { ChatTransport, UIMessageChunk } from 'ai';

import type { AgentUIMessage } from '../features/agent/types';

const TERMINAL_CHUNK_TYPES: ReadonlySet<string> = new Set(['finish', 'error', 'abort']);

/**
 * The subset of the IPC surface the transport needs. Accepts the real
 * `invokeIpc`/`subscribeIpcEvent` functions, but tests can inject fakes so no
 * Electron preload or network is required.
 */
export interface AgentChatInvoke {
  (channel: 'agent.chat.start', input: AgentChatStartInput): Promise<{ runId: string }>;
  (channel: 'agent.chat.cancel', input: AgentChatCancelInput): Promise<{ cancelled: boolean }>;
  (
    channel: 'agent.chat.reconnect',
    input: AgentChatReconnectInput,
  ): Promise<AgentChatReconnectOutput>;
}

export type AgentStreamSubscribe = (
  event: 'agent.stream',
  listener: (payload: AgentStreamEvent) => void,
) => () => void;

export interface IpcChatTransportOptions {
  invoke: AgentChatInvoke;
  subscribe: AgentStreamSubscribe;
  sessionId: string;
}

/**
 * `ChatTransport` that drives `useChat` over the desktop IPC bridge: one
 * `agent.chat.start` invocation per request and one multiplexed `agent.stream`
 * event channel filtered by `runId`.
 */
export class IpcChatTransport implements ChatTransport<AgentUIMessage> {
  /**
   * `agent.chat.reconnect` replays the run from its first chunk, so the chat
   * must reset its streamed message before applying the replayed chunks.
   */
  readonly resumeStreamIsReplay = true;

  constructor(private readonly options: IpcChatTransportOptions) {}

  async sendMessages(
    input: Parameters<ChatTransport<AgentUIMessage>['sendMessages']>[0],
  ): Promise<ReadableStream<UIMessageChunk>> {
    const runId = crypto.randomUUID();
    const { invoke, subscribe, sessionId } = this.options;
    const abortSignal = input.abortSignal;
    // Correlate on the run id we request plus the id the runtime reports for
    // the started run (normally the same id).
    const runIds = new Set<string>([runId]);

    let controller!: ReadableStreamDefaultController<UIMessageChunk>;
    let unsubscribe: (() => void) | undefined;
    let abortListener: (() => void) | undefined;
    let settled = false;

    const release = (): boolean => {
      if (settled) {
        return false;
      }
      settled = true;
      unsubscribe?.();
      unsubscribe = undefined;
      if (abortSignal !== undefined && abortListener !== undefined) {
        abortSignal.removeEventListener('abort', abortListener);
      }
      return true;
    };

    const close = (): void => {
      if (!release()) {
        return;
      }
      try {
        controller.close();
      } catch {
        // The stream may already have been cancelled by its reader.
      }
    };

    const cancelRun = (): void => {
      if (!release()) {
        return;
      }
      void invoke('agent.chat.cancel', { sessionId, runId });
    };

    const onAbort = (): void => {
      if (!release()) {
        return;
      }
      // A still-reading consumer should finish cleanly; the chat stops reading
      // on abort, in which case closing the controller below is a no-op.
      try {
        controller.close();
      } catch {
        // The stream may already have been cancelled by its reader.
      }
      void invoke('agent.chat.cancel', { sessionId, runId });
    };

    const stream = new ReadableStream<UIMessageChunk>({
      start: (streamController) => {
        controller = streamController;
      },
      cancel: () => {
        cancelRun();
      },
    });

    // Subscribe before starting the run so no early chunk is missed. The
    // channel is shared by every chat, so ignore chunks from other runs.
    unsubscribe = subscribe('agent.stream', (payload) => {
      if (settled || !runIds.has(payload.runId)) {
        return;
      }
      const chunk = payload.chunk as UIMessageChunk;
      controller.enqueue(chunk);
      if (TERMINAL_CHUNK_TYPES.has(chunk.type)) {
        close();
      }
    });

    if (abortSignal !== undefined) {
      abortListener = onAbort;
      abortSignal.addEventListener('abort', abortListener, { once: true });
      if (abortSignal.aborted) {
        onAbort();
      }
    }

    if (!settled) {
      try {
        const started = await invoke('agent.chat.start', {
          sessionId,
          runId,
          // The contract treats messages as plain records; copy them so the
          // UIMessage interface does not need an index signature.
          messages: input.messages.map((message) => ({ ...message })),
          trigger: input.trigger,
          ...(input.messageId === undefined ? {} : { messageId: input.messageId }),
        });
        runIds.add(started.runId);
      } catch (error) {
        if (release()) {
          try {
            controller.error(error);
          } catch {
            // The stream may already have been cancelled by its reader.
          }
        }
        throw error;
      }
    }

    return stream;
  }

  async reconnectToStream(
    input: Parameters<ChatTransport<AgentUIMessage>['reconnectToStream']>[0],
  ): Promise<ReadableStream<UIMessageChunk> | null> {
    const result = await this.options.invoke('agent.chat.reconnect', {
      sessionId: input.chatId,
    });
    if (result.runId === undefined) {
      return null;
    }

    return new ReadableStream<UIMessageChunk>({
      start: (controller) => {
        for (const chunk of result.chunks) {
          controller.enqueue(chunk as UIMessageChunk);
        }
        controller.close();
      },
    });
  }
}
