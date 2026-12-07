import type { ResearchService } from '@product-intelligence/core';
import type { IpcInput, IpcOutput } from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

/**
 * `research.*` IPC handlers.
 *
 * The router (Task 1.2) owns channel registration, input/output validation and
 * error normalization. This module returns contract-typed implementations that
 * the router wraps with `fromMap`/`createIpcHandler`; it deliberately does not
 * import the router to avoid a circular dependency.
 */

export const RESEARCH_IPC_CHANNELS = [
  'research.create',
  'research.list',
  'research.get',
  'research.start',
  'research.pause',
  'research.resume',
  'research.cancel',
] as const;

export type ResearchIpcChannel = (typeof RESEARCH_IPC_CHANNELS)[number];

export type ResearchIpcHandlers = {
  [K in ResearchIpcChannel]: (input: IpcInput<K>) => Promise<IpcOutput<K>>;
};

function requireTask(research: ResearchService, taskId: string) {
  const task = research.get(taskId);
  if (task === undefined) {
    throw new AppError('INVALID_INPUT', `research task not found: ${taskId}`, {
      context: { reason: 'not_found', taskId },
    });
  }
  return task;
}

export function createResearchIpcHandlers(research: ResearchService): ResearchIpcHandlers {
  return {
    'research.create': async (input) => research.create(input),
    'research.list': async (input) => research.list(input),
    'research.get': async (input) => requireTask(research, input.id),
    'research.start': async (input) => research.start(input.id),
    'research.pause': async (input) => research.pause(input.id),
    'research.resume': async (input) => research.resume(input.id),
    'research.cancel': async (input) => research.cancel(input.id),
  };
}
