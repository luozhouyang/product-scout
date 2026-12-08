import type { ResearchService } from '@product-intelligence/core';
import type { IpcInput, IpcOutput } from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

import { deleteReportFile } from '../../services/report-file.ts';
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

export interface ResearchIpcDependencies {
  /**
   * Real reports root used to safely remove generated report files. Omitted in
   * focused router tests that never touch report files.
   */
  reportsDir?: string;
}

function requireTask(research: ResearchService, taskId: string) {
  const task = research.get(taskId);
  if (task === undefined) {
    throw new AppError('INVALID_INPUT', `research task not found: ${taskId}`, {
      context: { reason: 'not_found', taskId },
    });
  }
  return task;
}

export function createResearchIpcHandlers(
  research: ResearchService,
  dependencies: ResearchIpcDependencies = {},
): ResearchIpcHandlers {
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
    'research.delete': async (input) => {
      // The typed service returns a result object; the boolean branch keeps
      // narrow injected services (router tests) working without file cleanup.
      const result = (await research.delete(input.id)) as
        | boolean
        | { deleted: boolean; reportFilePaths: string[] };
      const deleted = typeof result === 'boolean' ? result : result.deleted;
      const reportFilePaths = typeof result === 'boolean' ? [] : result.reportFilePaths;

      // The service captured every report path before deleting the rows. Files
      // outside the reports root (or symlinks) are ignored by the helper.
      if (dependencies.reportsDir !== undefined) {
        const reportsDir = dependencies.reportsDir;
        await Promise.all(
          reportFilePaths.map((filePath) => deleteReportFile(reportsDir, filePath)),
        );
      }
      return { deleted };
    },
    'research.start': async (input) => research.start(input.id),
    ...createResearchControlIpcHandlers(research),
  };
}
