import type { ResearchService } from '@product-intelligence/core';
import {
  ResearchIdInputSchema,
  ResearchListInputSchema,
  ResearchTaskInputSchema,
} from '@product-intelligence/contracts';
import { AppError } from '@product-intelligence/shared';

/**
 * `research.*` IPC handlers.
 *
 * The router (Task 1.2) owns channel registration and sender validation. This
 * module deliberately does not import the router: it returns a plain
 * channel → handler map so the router can register these alongside its M1
 * read-only channels without a circular dependency.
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

export type ResearchIpcHandler = (input: unknown) => Promise<unknown>;

export type ResearchIpcHandlers = Record<ResearchIpcChannel, ResearchIpcHandler>;

function invalid(channel: ResearchIpcChannel, message: string): AppError {
  return new AppError('INVALID_INPUT', `${channel}: ${message}`);
}

function requireTask(research: ResearchService, taskId: string) {
  const task = research.get(taskId);
  if (task === undefined) {
    throw new AppError('INVALID_INPUT', `research task not found: ${taskId}`);
  }
  return task;
}

export function createResearchIpcHandlers(research: ResearchService): ResearchIpcHandlers {
  return {
    'research.create': async (input) => {
      const parsed = ResearchTaskInputSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid('research.create', parsed.error.message);
      }
      return research.create(parsed.data);
    },

    'research.list': async (input) => {
      const parsed = ResearchListInputSchema.safeParse(input ?? {});
      if (!parsed.success) {
        throw invalid('research.list', parsed.error.message);
      }
      return research.list(parsed.data);
    },

    'research.get': async (input) => {
      const parsed = ResearchIdInputSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid('research.get', parsed.error.message);
      }
      return requireTask(research, parsed.data.id);
    },

    'research.start': async (input) => {
      const parsed = ResearchIdInputSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid('research.start', parsed.error.message);
      }
      return research.start(parsed.data.id);
    },

    'research.pause': async (input) => {
      const parsed = ResearchIdInputSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid('research.pause', parsed.error.message);
      }
      return research.pause(parsed.data.id);
    },

    'research.resume': async (input) => {
      const parsed = ResearchIdInputSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid('research.resume', parsed.error.message);
      }
      return research.resume(parsed.data.id);
    },

    'research.cancel': async (input) => {
      const parsed = ResearchIdInputSchema.safeParse(input);
      if (!parsed.success) {
        throw invalid('research.cancel', parsed.error.message);
      }
      return research.cancel(parsed.data.id);
    },
  };
}
