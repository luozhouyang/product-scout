import { describe, expect, it } from 'vitest';

import { planQuickToast, type QuickToastSnapshot } from './toast.ts';

const IDLE: QuickToastSnapshot = {
  status: 'idle',
  message: 'Ready',
  collectedCount: 3,
  warningCount: 1,
  errorCode: undefined,
};

describe('planQuickToast', () => {
  it('shows a toast and snapshots the current fields for restoration', () => {
    const plan = planQuickToast({ text: '已加入商品库', collectionActive: false, snapshot: IDLE });

    expect(plan).toEqual({
      show: true,
      patch: { status: 'completed', message: '已加入商品库', errorCode: undefined },
      restore: IDLE,
    });
  });

  it('renders failure tones as an error overlay', () => {
    const plan = planQuickToast({
      text: '未找到该商品详情，请刷新后重试',
      collectionActive: false,
      snapshot: IDLE,
      tone: 'error',
    });

    expect(plan.show && plan.patch.status).toBe('error');
    expect(plan.show && plan.patch.errorCode).toBeUndefined();
  });

  it('clears a stale error code in the toast patch', () => {
    const plan = planQuickToast({
      text: '已加入商品库',
      collectionActive: false,
      snapshot: { ...IDLE, status: 'error', errorCode: 'EXTRACTION_FAILED' },
    });

    expect(plan.show && plan.patch.errorCode).toBeUndefined();
    expect(plan.show && plan.restore.errorCode).toBe('EXTRACTION_FAILED');
  });

  it('yields to a running or paused collection', () => {
    expect(
      planQuickToast({ text: '已加入商品库', collectionActive: true, snapshot: IDLE }),
    ).toEqual({ show: false, reason: 'collection-active' });
    expect(
      planQuickToast({
        text: '已加入商品库',
        collectionActive: false,
        snapshot: { ...IDLE, status: 'collecting' },
      }),
    ).toEqual({ show: false, reason: 'collection-active' });
    expect(
      planQuickToast({
        text: '已加入商品库',
        collectionActive: false,
        snapshot: { ...IDLE, status: 'paused' },
      }),
    ).toEqual({ show: false, reason: 'collection-active' });
  });

  it('skips empty text and truncates long text', () => {
    expect(planQuickToast({ text: '', collectionActive: false, snapshot: IDLE })).toEqual({
      show: false,
      reason: 'empty',
    });

    const plan = planQuickToast({ text: 'x'.repeat(500), collectionActive: false, snapshot: IDLE });
    expect(plan.show && plan.patch.message).toHaveLength(200);
  });

  it('does not mutate the snapshot it restores', () => {
    const snapshot = { ...IDLE };
    const plan = planQuickToast({ text: '已加入商品库', collectionActive: false, snapshot });
    if (plan.show) {
      plan.restore.collectedCount = 99;
    }
    expect(snapshot.collectedCount).toBe(3);
  });
});
