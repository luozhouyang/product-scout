import type {
  AgentChatCancelInput,
  AgentChatReconnectInput,
  AgentChatReconnectOutput,
  AgentChatStartInput,
  AgentGetSessionOutput,
  AgentMessage,
  AgentSession,
  AgentSessionIdInput,
  AgentSessionStatus,
  AgentToolCall,
} from '@product-intelligence/contracts';
import { AppError, REDACTED, redactSecrets } from '@product-intelligence/shared';
import type {
  LanguageModel,
  ToolLoopAgent,
  ToolSet,
  UIMessage,
  UIMessageChunk,
  UIMessageStreamOutcome,
} from 'ai';
import { createAgentUIStream, createUIMessageStream, generateId } from 'ai';

import type { AgentStreamRegistry } from './stream-registry.ts';

/**
 * Desktop agent service: the bridge between the AI SDK native agent loop and
 * the renderer (over IPC) plus SQLite (through a narrow repository port).
 *
 * Nothing here reads environment variables, imports Electron, or opens the
 * database directly; the composition root injects all of it.
 */

/**
 * Narrow IPC sender port. Structurally identical to the registry's sender, so
 * a `WebContents` satisfies both.
 */
export interface StreamSender {
  send(channel: string, payload: unknown): void;
  isDestroyed?(): boolean;
}

/** Only the repository methods this service actually needs. */
export interface AgentRepositoryPort {
  saveSession(session: AgentSession): void;
  getSession(sessionId: string): AgentSession | undefined;
  listSessions(): AgentSession[];
  saveMessage(message: AgentMessage): void;
  listMessages(sessionId: string): AgentMessage[];
  saveToolCall(call: AgentToolCall): void;
}

export interface AgentServiceOptions {
  createModel: () => LanguageModel;
  createAgent: (model: LanguageModel) => ToolLoopAgent<never, ToolSet>;
  repository: AgentRepositoryPort;
  streams: AgentStreamRegistry;
  now?: () => string;
  createId?: () => string;
  /**
   * Accepted so the composition root can keep one configuration object. The
   * injected `createAgent` closes over them (the service never reaches inside
   * a `ToolLoopAgent`).
   */
  maxSteps?: number;
  maxTokens?: number;
}

interface KnownToolCall {
  tool: string;
  input: unknown;
}

const DEFAULT_GOAL = 'Research session';
const UNKNOWN_TOOL = 'unknown';
const MAX_ERROR_LENGTH = 280;

/** Common bearer-token shaped secrets (`sk-...`, `sk-proj-...`). */
const API_KEY_TOKEN_PATTERN = /\bsk-[A-Za-z0-9][A-Za-z0-9_-]{2,}/g;
const BEARER_TOKEN_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const NAMED_SECRET_PATTERN =
  /("?(?:api[-_]?key|access[-_]?key|authorization|token|secret|password)"?\s*[:=]\s*"?)[^"\s,}]+/gi;

/**
 * Turns any thrown/reported error into one IPC-safe line.
 *
 * Structured payloads are passed through `redactSecrets` (key-based redaction);
 * `Error` messages and strings get pattern-based redaction instead, because
 * the secret is usually embedded in free text there. The result is truncated
 * so a raw provider body cannot flood the renderer.
 */
export function redactStreamError(error: unknown): string {
  let message: string;
  if (error instanceof Error) {
    message = error.message;
  } else if (typeof error === 'string') {
    message = error;
  } else {
    try {
      message = JSON.stringify(redactSecrets(error)) ?? String(error);
    } catch {
      message = String(error);
    }
  }

  const redacted = message
    .replace(API_KEY_TOKEN_PATTERN, REDACTED)
    .replace(BEARER_TOKEN_PATTERN, REDACTED)
    .replace(NAMED_SECRET_PATTERN, `$1${REDACTED}`);

  const normalized = redacted.replace(/\s+/g, ' ').trim();
  if (normalized.length === 0) return 'The research run failed';
  return normalized.length > MAX_ERROR_LENGTH
    ? `${normalized.slice(0, MAX_ERROR_LENGTH)}…`
    : normalized;
}

export class AgentService {
  private readonly createModel: () => LanguageModel;
  private readonly createAgent: (model: LanguageModel) => ToolLoopAgent<never, ToolSet>;
  private readonly repository: AgentRepositoryPort;
  private readonly streams: AgentStreamRegistry;
  private readonly now: () => string;
  private readonly createId: () => string;

  /** runId → abort controller for every in-flight run. */
  private readonly controllers = new Map<string, AbortController>();
  /** sessionId → the single run allowed to be active for that session. */
  private readonly activeRunBySession = new Map<string, string>();

  constructor(options: AgentServiceOptions) {
    this.createModel = options.createModel;
    this.createAgent = options.createAgent;
    this.repository = options.repository;
    this.streams = options.streams;
    this.now = options.now ?? (() => new Date().toISOString());
    this.createId = options.createId ?? (() => generateId());
    // `maxSteps` / `maxTokens` stay on the options object for the composition
    // root; the injected `createAgent` owns them (the service never reaches
    // inside a `ToolLoopAgent`).
  }

  /**
   * Starts a run and returns immediately; chunks are streamed through the
   * registry. Persists the session and the newest user message first so a
   * renderer reload during the run can rebuild the conversation.
   */
  async startChat(input: AgentChatStartInput, sender: StreamSender): Promise<{ runId: string }> {
    if (this.activeRunBySession.has(input.sessionId)) {
      throw new AppError('INVALID_INPUT', 'A research run is already active for this session');
    }

    const runId = input.runId ?? this.createId();
    // A renderer-supplied run id must never alias an in-flight run: `open`
    // would reset that run's buffer and the map writes would clobber its
    // controller.
    if (this.controllers.has(runId)) {
      throw new AppError('INVALID_INPUT', 'A research run with this id is already active');
    }

    const controller = new AbortController();

    this.controllers.set(runId, controller);
    this.activeRunBySession.set(input.sessionId, runId);
    this.streams.open(runId, sender);

    try {
      this.ensureSession(input.sessionId, input.messages);
      this.persistLastUserMessage(input.sessionId, input.messages);
    } catch (error) {
      this.releaseRun(runId, input.sessionId);
      throw new AppError('DATABASE_ERROR', 'Unable to persist the research session', {
        cause: error,
      });
    }

    // Deliberately not awaited: the IPC handler must return the run id while
    // the model stream is still open, so agent/model construction is deferred
    // to a microtask and does not tax the `startChat` round trip. `runChat`
    // owns its own failure handling; this catch is a last-resort guard so a
    // bug cannot swallow the error.
    queueMicrotask(() => {
      void this.runChat(runId, input, controller.signal).catch((error: unknown) => {
        try {
          this.streams.push(runId, { type: 'error', errorText: redactStreamError(error) });
          this.saveSessionStatus(
            input.sessionId,
            controller.signal.aborted ? 'cancelled' : 'failed',
          );
        } catch {
          // A persistence failure here must not become an unhandled rejection.
        } finally {
          this.releaseRun(runId, input.sessionId);
        }
      });
    });

    return { runId };
  }

  /** Aborts a run when the controller exists and belongs to `sessionId`. */
  async cancel(input: AgentChatCancelInput): Promise<{ cancelled: boolean }> {
    if (this.activeRunBySession.get(input.sessionId) !== input.runId) {
      return { cancelled: false };
    }
    const controller = this.controllers.get(input.runId);
    if (controller === undefined) return { cancelled: false };
    controller.abort();
    return { cancelled: true };
  }

  /** Replays the buffered chunks of the session's active run, if any. */
  reconnect(input: AgentChatReconnectInput): AgentChatReconnectOutput {
    const runId = this.activeRunBySession.get(input.sessionId);
    if (runId === undefined) return { chunks: [] };

    const replay = this.streams.reconnect(runId);
    if (replay === undefined) return { chunks: [] };

    // Buffer chunks are always UI-message objects; the contract keeps them as
    // loose records until the renderer validates them.
    return { runId, chunks: replay.chunks as Record<string, unknown>[] };
  }

  getSession(input: AgentSessionIdInput): AgentGetSessionOutput {
    const session = this.repository.getSession(input.sessionId);
    if (session === undefined) {
      throw new AppError('INVALID_INPUT', `Agent session "${input.sessionId}" does not exist`);
    }
    return { session, messages: this.repository.listMessages(input.sessionId) };
  }

  listSessions(): AgentSession[] {
    return this.repository.listSessions();
  }

  /**
   * Runs the agent and mirrors the UI stream into the registry.
   *
   * `createUIMessageStream` is used exactly as the brief requires: the agent
   * UI stream is merged into a writing stream whose `onEnd` gives us the final
   * `responseMessage` and the operation `outcome`. The inner stream's outcome
   * is copied into the outer writer so `completed`/`failed`/`aborted` are not
   * lost between the two wrappers.
   */
  private async runChat(
    runId: string,
    input: AgentChatStartInput,
    signal: AbortSignal,
  ): Promise<void> {
    const sessionId = input.sessionId;
    const knownToolCalls = new Map<string, KnownToolCall>();
    try {
      const model = this.createModel();
      const agent = this.createAgent(model);

      const stream = createUIMessageStream<UIMessage>({
        originalMessages: toUiMessages(input.messages),
        onError: redactStreamError,
        onEnd: ({ responseMessage, outcome, isAborted, isCancelled }) => {
          this.finishRun(sessionId, responseMessage, outcome, knownToolCalls, {
            signal,
            isAborted,
            isCancelled: isCancelled === true,
          });
        },
        execute: async ({ writer }) => {
          const inner = await createAgentUIStream({
            agent,
            uiMessages: input.messages,
            abortSignal: signal,
            sendReasoning: true,
            onError: redactStreamError,
            onEnd: ({ outcome }) => {
              writer.setOutcome(outcome);
            },
          });
          writer.merge(inner);
        },
      });

      for await (const chunk of stream) {
        this.streams.push(runId, chunk);
        this.recordToolCall(sessionId, knownToolCalls, chunk);
      }
    } catch (error) {
      this.streams.push(runId, { type: 'error', errorText: redactStreamError(error) });
      const status = signal.aborted ? 'cancelled' : 'failed';
      this.settleRemainingToolCalls(sessionId, knownToolCalls, status);
      this.saveSessionStatus(sessionId, status);
    } finally {
      this.releaseRun(runId, sessionId);
    }
  }

  private finishRun(
    sessionId: string,
    responseMessage: UIMessage,
    outcome: UIMessageStreamOutcome,
    knownToolCalls: Map<string, KnownToolCall>,
    flags: { signal: AbortSignal; isAborted: boolean; isCancelled: boolean },
  ): void {
    const parts = responseMessage.parts;
    const hasContent = parts.length > 0;

    if (responseMessage.id.length > 0 && hasContent) {
      this.repository.saveMessage({
        id: responseMessage.id,
        sessionId,
        role: 'assistant',
        content: textOfParts(parts),
        parts,
        createdAt: this.now(),
      });
    }

    const status = resolveSessionStatus(outcome, flags);
    // An empty "completed" response is not a successful research answer.
    const sessionStatus = status === 'completed' && !hasContent ? 'failed' : status;
    // A run that did not complete must not leave tool rows running/pending.
    if (sessionStatus !== 'completed') {
      this.settleRemainingToolCalls(sessionId, knownToolCalls, sessionStatus);
    }
    this.saveSessionStatus(sessionId, sessionStatus);
  }

  /**
   * Forces every still-known tool call to a terminal state. Used when the run
   * ends (cancelled/failed) before the call produced a final output.
   */
  private settleRemainingToolCalls(
    sessionId: string,
    known: Map<string, KnownToolCall>,
    status: 'cancelled' | 'failed',
  ): void {
    if (known.size === 0) return;

    const error =
      status === 'cancelled'
        ? 'The research run ended before the tool call finished (cancelled)'
        : 'The research run failed before the tool call finished';
    const completedAt = this.now();

    for (const [id, call] of known) {
      this.repository.saveToolCall({
        id,
        sessionId,
        tool: call.tool,
        input: call.input,
        status,
        completedAt,
        error: redactStreamError(error),
        evidenceIds: [],
      });
    }
    known.clear();
  }

  /**
   * Persists tool lifecycle events from UI chunks. Evidence ids are unknown at
   * this layer and default to `[]`; a later task links them.
   */
  private recordToolCall(
    sessionId: string,
    known: Map<string, KnownToolCall>,
    chunk: UIMessageChunk,
  ): void {
    switch (chunk.type) {
      case 'tool-input-available': {
        known.set(chunk.toolCallId, { tool: chunk.toolName, input: chunk.input });
        this.repository.saveToolCall({
          id: chunk.toolCallId,
          sessionId,
          tool: chunk.toolName,
          input: chunk.input,
          status: 'running',
          startedAt: this.now(),
          evidenceIds: [],
        });
        return;
      }

      case 'tool-input-error': {
        known.set(chunk.toolCallId, { tool: chunk.toolName, input: chunk.input });
        this.repository.saveToolCall({
          id: chunk.toolCallId,
          sessionId,
          tool: chunk.toolName,
          input: chunk.input,
          status: 'failed',
          startedAt: this.now(),
          completedAt: this.now(),
          error: redactStreamError(chunk.errorText),
          evidenceIds: [],
        });
        return;
      }

      case 'tool-approval-request': {
        const call = known.get(chunk.toolCallId);
        this.repository.saveToolCall({
          id: chunk.toolCallId,
          sessionId,
          tool: call?.tool ?? UNKNOWN_TOOL,
          input: call?.input ?? chunk.inputSchemaInput ?? null,
          status: 'pending',
          evidenceIds: [],
        });
        return;
      }

      case 'tool-output-available': {
        // A preliminary result is an intermediate preview, not the outcome:
        // keep the call running and in the known map until the final chunk.
        if (chunk.preliminary === true) return;
        const call = known.get(chunk.toolCallId);
        this.repository.saveToolCall({
          id: chunk.toolCallId,
          sessionId,
          tool: call?.tool ?? UNKNOWN_TOOL,
          input: call?.input ?? null,
          output: chunk.output,
          status: 'succeeded',
          completedAt: this.now(),
          evidenceIds: [],
        });
        known.delete(chunk.toolCallId);
        return;
      }

      case 'tool-output-error': {
        const call = known.get(chunk.toolCallId);
        this.repository.saveToolCall({
          id: chunk.toolCallId,
          sessionId,
          tool: call?.tool ?? UNKNOWN_TOOL,
          input: call?.input ?? null,
          status: 'failed',
          completedAt: this.now(),
          error: redactStreamError(chunk.errorText),
          evidenceIds: [],
        });
        known.delete(chunk.toolCallId);
        return;
      }

      case 'tool-output-denied': {
        const call = known.get(chunk.toolCallId);
        this.repository.saveToolCall({
          id: chunk.toolCallId,
          sessionId,
          tool: call?.tool ?? UNKNOWN_TOOL,
          input: call?.input ?? null,
          status: 'cancelled',
          completedAt: this.now(),
          error: 'tool call denied',
          evidenceIds: [],
        });
        known.delete(chunk.toolCallId);
        return;
      }

      default:
        return;
    }
  }

  private ensureSession(sessionId: string, messages: readonly Record<string, unknown>[]): void {
    const existing = this.repository.getSession(sessionId);
    if (existing !== undefined) {
      // A new run reopens the session; goal/metadata/createdAt are preserved.
      this.repository.saveSession({ ...existing, status: 'active', updatedAt: this.now() });
      return;
    }
    this.repository.saveSession({
      id: sessionId,
      goal: goalFromMessages(messages),
      status: 'active',
      createdAt: this.now(),
      metadata: {},
    });
  }

  /**
   * Upserts the newest user message. Other input roles (assistant/system/tool)
   * are not written here: assistant output is persisted from `onEnd` and the
   * renderer owns system/tool rows.
   */
  private persistLastUserMessage(
    sessionId: string,
    messages: readonly Record<string, unknown>[],
  ): void {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message === undefined || message['role'] !== 'user') continue;

      const parts = asParts(message['parts']);
      const rawId = message['id'];
      const id = typeof rawId === 'string' && rawId.length > 0 ? rawId : generateId();

      this.repository.saveMessage({
        id,
        sessionId,
        role: 'user',
        content: textOfParts(parts),
        createdAt: this.now(),
        ...(parts.length === 0 ? {} : { parts }),
      });
      return;
    }
  }

  private saveSessionStatus(sessionId: string, status: AgentSessionStatus): void {
    const existing = this.repository.getSession(sessionId);
    const timestamp = this.now();

    if (existing === undefined) {
      this.repository.saveSession({
        id: sessionId,
        goal: DEFAULT_GOAL,
        status,
        createdAt: timestamp,
        metadata: {},
      });
      return;
    }

    this.repository.saveSession({ ...existing, status, updatedAt: timestamp });
  }

  private releaseRun(runId: string, sessionId: string): void {
    this.streams.close(runId);
    this.streams.dispose(runId);
    this.controllers.delete(runId);
    if (this.activeRunBySession.get(sessionId) === runId) {
      this.activeRunBySession.delete(sessionId);
    }
  }
}

function resolveSessionStatus(
  outcome: UIMessageStreamOutcome,
  flags: { signal: AbortSignal; isAborted: boolean; isCancelled: boolean },
): Exclude<AgentSessionStatus, 'active'> {
  // Cancellation surfaces as either `aborted` or an `AbortError` failure.
  if (flags.signal.aborted) return 'cancelled';

  switch (outcome.status) {
    case 'completed':
      return 'completed';
    case 'aborted':
      return 'cancelled';
    case 'failed':
      return 'failed';
    default:
      // Consumer cancellation before any outcome was declared, or an
      // undeclared stream: never report success.
      return flags.isCancelled || flags.isAborted ? 'cancelled' : 'failed';
  }
}

function toUiMessages(messages: readonly Record<string, unknown>[]): UIMessage[] {
  // The IPC contract keeps messages loose until the AI SDK validates them.
  return messages as unknown as UIMessage[];
}

function asParts(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Concatenates the text parts of a UI message (or plain part array). */
function textOfParts(parts: readonly unknown[]): string {
  const texts: string[] = [];
  for (const part of parts) {
    if (typeof part !== 'object' || part === null) continue;
    const record = part as Record<string, unknown>;
    if (record['type'] === 'text' && typeof record['text'] === 'string') {
      texts.push(record['text']);
    }
  }
  return texts.join('');
}

function goalFromMessages(messages: readonly Record<string, unknown>[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message === undefined || message['role'] !== 'user') continue;
    const text = textOfParts(asParts(message['parts'])).trim();
    if (text.length > 0) return text.slice(0, 200);
  }
  return DEFAULT_GOAL;
}
