import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * Minimal OpenAI-compatible chat-completions server for the Electron E2E.
 *
 * The wired research agent has no tool registry yet, so the stub only needs to
 * stream a short text answer. It speaks the same SSE chunk shape
 * `@ai-sdk/openai-compatible` expects, with no external dependencies and no
 * outbound network access.
 */

export const MOCK_MODEL_ID = 'mock';
export const MOCK_ANSWER = 'Mock research answer: botanical wall art is promising.';

export interface MockOpenAIServer {
  /** Origin including the port, without a trailing slash. */
  url: string;
  close: () => Promise<void>;
}

interface ChatCompletionChunk {
  id: string;
  object: 'chat.completion.chunk';
  created: number;
  model: string;
  choices: Array<{
    index: number;
    delta: Record<string, unknown>;
    finish_reason: string | null;
  }>;
}

function isChatCompletionsPath(url: string | undefined): boolean {
  if (url === undefined) return false;
  const path = url.split('?')[0] ?? '';
  return path === '/v1/chat/completions' || path === '/chat/completions';
}

function writeChunk(response: ServerResponse, chunk: ChatCompletionChunk): void {
  response.write(`data: ${JSON.stringify(chunk)}\n\n`);
}

function streamAnswer(response: ServerResponse): void {
  const created = Math.floor(Date.now() / 1000);
  const base = {
    id: 'chatcmpl-mock',
    object: 'chat.completion.chunk' as const,
    created,
    model: MOCK_MODEL_ID,
  };

  response.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });

  // The first delta advertises the assistant role, matching real providers.
  writeChunk(response, {
    ...base,
    choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }],
  });

  for (const piece of MOCK_ANSWER.match(/\s+|\S+/g) ?? [MOCK_ANSWER]) {
    writeChunk(response, {
      ...base,
      choices: [{ index: 0, delta: { content: piece }, finish_reason: null }],
    });
  }

  writeChunk(response, {
    ...base,
    choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
  });
  response.write('data: [DONE]\n\n');
  response.end();
}

function handleRequest(request: IncomingMessage, response: ServerResponse): void {
  if (request.method !== 'POST' || !isChatCompletionsPath(request.url)) {
    response.writeHead(404, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: { message: 'Not found' } }));
    return;
  }

  // Drain the request body before responding; the body is irrelevant here.
  request.resume();
  request.on('end', () => {
    streamAnswer(response);
  });
}

export async function startMockOpenAIServer(): Promise<MockOpenAIServer> {
  const server = createServer(handleRequest);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
