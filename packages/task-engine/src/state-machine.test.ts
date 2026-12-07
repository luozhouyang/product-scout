import { describe, expect, it } from 'vitest';

import { canTransition, transition } from './state-machine.ts';

describe('task state machine', () => {
  it('allows running -> waiting_for_browser', () => {
    expect(transition('running', 'waiting_for_browser')).toBe('waiting_for_browser');
  });

  it('rejects completed -> running', () => {
    expect(() => transition('completed', 'running')).toThrow('Invalid task transition');
  });

  it('rejects running -> pending', () => {
    expect(() => transition('running', 'pending')).toThrow('Invalid task transition');
  });

  it('allows pending -> running and pending -> cancelled', () => {
    expect(transition('pending', 'running')).toBe('running');
    expect(transition('pending', 'cancelled')).toBe('cancelled');
  });

  it('allows paused -> running and rejects paused -> completed', () => {
    expect(transition('paused', 'running')).toBe('running');
    expect(() => transition('paused', 'completed')).toThrow('Invalid task transition');
  });

  it('allows waiting_for_browser -> running and -> paused', () => {
    expect(transition('waiting_for_browser', 'running')).toBe('running');
    expect(transition('waiting_for_browser', 'paused')).toBe('paused');
  });

  it('pins every allowed transition from the brief table', () => {
    expect(transition('running', 'completed')).toBe('completed');
    expect(transition('running', 'partial')).toBe('partial');
    expect(transition('running', 'failed')).toBe('failed');
    expect(transition('running', 'cancelled')).toBe('cancelled');
    expect(transition('paused', 'cancelled')).toBe('cancelled');
    expect(transition('waiting_for_browser', 'failed')).toBe('failed');
    expect(transition('waiting_for_browser', 'cancelled')).toBe('cancelled');
  });

  it('rejects transitions missing from the brief table', () => {
    expect(() => transition('pending', 'completed')).toThrow('Invalid task transition');
    expect(() => transition('pending', 'paused')).toThrow('Invalid task transition');
    expect(() => transition('waiting_for_browser', 'completed')).toThrow('Invalid task transition');
    expect(() => transition('paused', 'failed')).toThrow('Invalid task transition');
  });

  it('treats terminal states as immutable', () => {
    for (const terminal of ['completed', 'partial', 'failed', 'cancelled'] as const) {
      for (const next of [
        'pending',
        'running',
        'waiting_for_browser',
        'paused',
        'completed',
        'partial',
        'failed',
        'cancelled',
      ] as const) {
        expect(canTransition(terminal, next)).toBe(false);
      }
    }
  });

  it('does not allow self transitions', () => {
    for (const status of [
      'pending',
      'running',
      'waiting_for_browser',
      'paused',
      'completed',
      'partial',
      'failed',
      'cancelled',
    ] as const) {
      expect(canTransition(status, status)).toBe(false);
    }
  });
});
