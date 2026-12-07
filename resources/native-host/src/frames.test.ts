import { describe, expect, it } from 'vitest';

import { AppError } from '@product-intelligence/shared';

import {
  EXTENSION_TO_HOST_MAX_BYTES,
  HOST_TO_EXTENSION_MAX_BYTES,
  FrameDecoder,
  encodeFrame,
} from './frames.ts';

describe('native messaging frames', () => {
  it('encodes a little-endian length prefix', () => {
    const frame = encodeFrame({ type: 'ping' });
    expect(frame.readUInt32LE(0)).toBe(frame.length - 4);
  });

  it('decodes messages split across chunks', () => {
    const decoder = new FrameDecoder();
    const frame = encodeFrame({ type: 'task.accepted', taskId: 'task-1' });
    expect(decoder.push(frame.subarray(0, 2))).toEqual([]);
    expect(decoder.push(frame.subarray(2, 7))).toEqual([]);
    expect(decoder.push(frame.subarray(7))).toEqual([{ type: 'task.accepted', taskId: 'task-1' }]);
  });

  it('decodes multiple frames from a single chunk', () => {
    const decoder = new FrameDecoder();
    const first = encodeFrame({ type: 'one' });
    const second = encodeFrame({ type: 'two' });
    expect(decoder.push(Buffer.concat([first, second]))).toEqual([
      { type: 'one' },
      { type: 'two' },
    ]);
  });

  it('rejects messages above the configured limit', () => {
    const decoder = new FrameDecoder({ maxBytes: 8 });
    expect(() => decoder.push(Buffer.from([9, 0, 0, 0, 1, 2, 3, 4, 5]))).toThrow('limit');
    try {
      decoder.push(Buffer.from([9, 0, 0, 0, 1, 2, 3, 4, 5]));
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('INVALID_DATA');
    }
  });

  it('rejects oversize outbound payloads', () => {
    expect(() => encodeFrame({ type: 'x', data: 'a'.repeat(64) }, { maxBytes: 16 })).toThrow(
      'limit',
    );
  });

  it('uses the protocol message size budgets', () => {
    expect(HOST_TO_EXTENSION_MAX_BYTES).toBe(1024 * 1024);
    expect(EXTENSION_TO_HOST_MAX_BYTES).toBe(4 * 1024 * 1024);
  });

  it('rejects frames that are not valid JSON', () => {
    const frame = Buffer.alloc(4 + 3);
    frame.writeUInt32LE(3, 0);
    frame.write('nope', 4, 'utf8');
    expect(() => new FrameDecoder().push(frame)).toThrow(AppError);
  });
});
