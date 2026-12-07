import { z } from 'zod';

import { AgentEventSchema } from '../domain/agent.ts';
import { ResearchTaskSchema, TaskStatusSchema } from '../domain/research.ts';
import { IdSchema } from '../schemas/primitives.ts';
import { AgentStreamEventSchema } from './api.ts';

export const ResearchTaskProgressEventSchema = z.object({
  taskId: IdSchema,
  status: TaskStatusSchema,
  progress: z.number().min(0).max(1),
  stepId: IdSchema.optional(),
  message: z.string().optional(),
});

export type ResearchTaskProgressEvent = z.infer<typeof ResearchTaskProgressEventSchema>;

export const IpcEventMap = {
  'research.task.updated': ResearchTaskSchema,
  'research.task.progress': ResearchTaskProgressEventSchema,
  'agent.events': AgentEventSchema,
  'agent.stream': AgentStreamEventSchema,
} as const;

export type IpcEventMap = typeof IpcEventMap;

export type IpcEventChannel = keyof IpcEventMap;

export type IpcEventPayload<K extends IpcEventChannel> = z.infer<IpcEventMap[K]>;
