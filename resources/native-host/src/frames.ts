import { AppError } from '@product-intelligence/shared';

/**
 * Native Messaging framing (Chrome docs): a 4-byte little-endian unsigned
 * payload length followed by a UTF-8 JSON body.
 */
export const HOST_TO_EXTENSION_MAX_BYTES = 1024 * 1024;
export const EXTENSION_TO_HOST_MAX_BYTES = 4 * 1024 * 1024;

const LENGTH_PREFIX_BYTES = 4;

export interface EncodeFrameOptions {
  /** Payload budget; defaults to the host -> extension limit. */
  maxBytes?: number;
}

export interface FrameDecoderOptions {
  /** Payload budget; defaults to the extension -> host limit. */
  maxBytes?: number;
}

function assertWithinLimit(byteLength: number, maxBytes: number): void {
  if (byteLength > maxBytes) {
    throw new AppError(
      'INVALID_DATA',
      `Native messaging message length ${byteLength} exceeds limit of ${maxBytes} bytes`,
      { context: { byteLength, maxBytes } },
    );
  }
}

/** Encodes one message as a little-endian length-prefixed buffer. */
export function encodeFrame(message: unknown, options: EncodeFrameOptions = {}): Buffer {
  const maxBytes = options.maxBytes ?? HOST_TO_EXTENSION_MAX_BYTES;
  const serialized = JSON.stringify(message);
  if (serialized === undefined) {
    throw new AppError('INVALID_DATA', 'Native messaging message is not serializable');
  }

  const body = Buffer.from(serialized, 'utf8');
  assertWithinLimit(body.length, maxBytes);

  const frame = Buffer.allocUnsafe(LENGTH_PREFIX_BYTES + body.length);
  frame.writeUInt32LE(body.length, 0);
  body.copy(frame, LENGTH_PREFIX_BYTES);
  return frame;
}

/** Incremental decoder that tolerates arbitrary chunk boundaries. */
export class FrameDecoder {
  readonly maxBytes: number;

  #chunks: Buffer[] = [];
  #buffered = 0;

  constructor(options: FrameDecoderOptions = {}) {
    this.maxBytes = options.maxBytes ?? EXTENSION_TO_HOST_MAX_BYTES;
  }

  /** Number of bytes waiting for a complete frame. */
  get pendingBytes(): number {
    return this.#buffered;
  }

  /** Consumes a chunk and returns every message it completed. */
  push(chunk: Buffer): unknown[] {
    if (chunk.length > 0) {
      this.#chunks.push(chunk);
      this.#buffered += chunk.length;
    }

    const messages: unknown[] = [];
    while (this.#buffered >= LENGTH_PREFIX_BYTES) {
      const header = this.#peek(LENGTH_PREFIX_BYTES);
      const length = header.readUInt32LE(0);
      assertWithinLimit(length, this.maxBytes);

      const frameLength = LENGTH_PREFIX_BYTES + length;
      if (this.#buffered < frameLength) {
        break;
      }

      const body = this.#consume(frameLength).subarray(LENGTH_PREFIX_BYTES);
      messages.push(this.#parseBody(body));
    }

    return messages;
  }

  /** Drops any partial frame, e.g. before reconnecting. */
  reset(): void {
    this.#chunks = [];
    this.#buffered = 0;
  }

  #parseBody(body: Buffer): unknown {
    try {
      return JSON.parse(body.toString('utf8')) as unknown;
    } catch (error) {
      throw new AppError('INVALID_DATA', 'Native messaging frame is not valid JSON', {
        cause: error,
      });
    }
  }

  #peek(count: number): Buffer {
    const first = this.#chunks[0];
    if (first !== undefined && first.length >= count) {
      return first.subarray(0, count);
    }
    return Buffer.concat(this.#chunks, this.#buffered).subarray(0, count);
  }

  #consume(count: number): Buffer {
    const first = this.#chunks[0];
    if (first !== undefined && first.length >= count) {
      const consumed = first.subarray(0, count);
      const rest = first.subarray(count);
      this.#chunks = rest.length > 0 ? [rest] : [];
      this.#buffered = rest.length;
      return consumed;
    }

    const combined = Buffer.concat(this.#chunks, this.#buffered);
    const consumed = combined.subarray(0, count);
    const rest = combined.subarray(count);
    this.#chunks = rest.length > 0 ? [rest] : [];
    this.#buffered = rest.length;
    return consumed;
  }
}
