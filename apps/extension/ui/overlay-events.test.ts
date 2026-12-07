import { describe, expect, it } from 'vitest';

import { readOverlayEnvelope } from './overlay-events';

describe('readOverlayEnvelope', () => {
  it('reads the routed overlay.status payload background forwards', () => {
    const update = readOverlayEnvelope({
      type: 'pi.overlay',
      envelope: {
        id: 'env-1',
        version: '1',
        type: 'overlay.status',
        timestamp: '2026-12-07T00:00:00.000Z',
        source: 'desktop',
        target: 'extension',
        correlationId: 'task-1',
        payload: {
          status: 'paused',
          message: '已暂停采集',
          platform: 'etsy',
          pageType: 'search',
          action: 'search',
          collectedCount: 12,
          warnings: ['missing price', 'missing rating'],
          progress: 0.4,
        },
      },
    });

    expect(update).toEqual({
      taskId: 'task-1',
      patch: {
        status: 'paused',
        message: '已暂停采集',
        platform: 'etsy',
        pageType: 'search',
        action: 'search',
        collectedCount: 12,
        warningCount: 2,
        progress: 0.4,
      },
    });
  });

  it('reads overlay.message without changing the status', () => {
    const update = readOverlayEnvelope({
      type: 'pi.overlay',
      envelope: {
        id: 'env-2',
        version: '1',
        type: 'overlay.message',
        timestamp: '2026-12-07T00:00:00.000Z',
        source: 'desktop',
        target: 'extension',
        payload: { message: '正在加载下一页' },
      },
    });

    expect(update).toEqual({ patch: { message: '正在加载下一页' } });
  });

  it('maps task events to overlay states', () => {
    expect(
      readOverlayEnvelope({
        type: 'pi.overlay',
        envelope: {
          type: 'task.failed',
          payload: { taskId: 'task-2', error: 'blocked', errorCode: 'EXTRACTION_FAILED' },
        },
      }),
    ).toEqual({
      taskId: 'task-2',
      patch: {
        status: 'error',
        errorCode: 'EXTRACTION_FAILED',
        message: 'blocked',
      },
    });

    expect(
      readOverlayEnvelope({
        type: 'pi.overlay',
        envelope: { type: 'task.completed', payload: { taskId: 'task-2' } },
      }),
    ).toMatchObject({ patch: { status: 'completed', progress: 1 } });
  });

  it('ignores non-overlay and unknown envelopes', () => {
    expect(readOverlayEnvelope({ type: 'pi.collect' })).toBeUndefined();
    expect(
      readOverlayEnvelope({
        type: 'pi.overlay',
        envelope: { type: 'unrelated.event', payload: {} },
      }),
    ).toBeUndefined();
  });
});
