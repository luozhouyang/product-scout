import type { ResearchService } from '@product-intelligence/core';
import type { IpcInput, IpcOutput } from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

import { RESEARCH_CONTROL_CHANNELS, createResearchControlIpcHandlers } from './research-controls';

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
  'research.update',
  'research.delete',
  'research.start',
  ...RESEARCH_CONTROL_CHANNELS,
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
    'research.update': async (input) => {
      const updated = research.update(input.id, input.name);
      if (updated === undefined) {
        throw new AppError('INVALID_INPUT', `research task not found: ${input.id}`, {
          context: { reason: 'not_found', taskId: input.id },
        });
      }
      return updated;
    },
    'research.delete': async (input) => ({ deleted: research.delete(input.id) }),
    'research.start': async (input) => research.start(input.id),
    ...createResearchControlIpcHandlers(research),
  };
}
