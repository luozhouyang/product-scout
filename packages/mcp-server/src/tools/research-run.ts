import {
  ResearchContextSchema,
  ResearchCriticReportSchema,
  ResearchPublishResultSchema,
  ResearchRunNoteSchema,
  ResearchTaskSchema,
} from '@product-scout/contracts';
import { AppError } from '@product-scout/shared';
import { z } from 'zod';

import type { McpServices } from '../services.ts';
import { defineTool, type McpToolDefinition } from '../tool-registry.ts';
import { baseResultSchema, resultSchema, uniqueStrings, unsupported } from './helpers.ts';

const idSchema = z.string().min(1);

const researchRunInput = z.object({
  goal: z.string().min(1),
  platforms: z.array(z.string().min(1)).min(1),
  markets: z.array(z.string().min(1)).optional(),
  targetProfitMargin: z.number().min(0).max(1).optional(),
  competitionPreference: z.enum(['low', 'medium', 'high', 'any']).optional(),
  timeRange: z
    .object({ from: z.string().min(1).optional(), to: z.string().min(1).optional() })
    .optional(),
});

/** Publish refusals carry the blocking findings in the error context. */
function refusalWarnings(error: AppError): string[] {
  const warnings = [`CONTRACT_REFUSED: ${error.message}`];
  const findings = error.context?.['findings'];
  if (!Array.isArray(findings)) {
    return warnings;
  }
  for (const finding of findings) {
    if (finding === null || typeof finding !== 'object') {
      continue;
    }
    const { code, message } = finding as { code?: unknown; message?: unknown };
    if (typeof code !== 'string' || typeof message !== 'string') {
      continue;
    }
    warnings.push(`${code}: ${message}`);
  }
  return warnings;
}

export function researchRunTools(services: McpServices): McpToolDefinition[] {
  return [
    defineTool({
      name: 'start_research',
      description:
        'Open a research run (markets, platforms, constraints), create and start its persisted research task, and link the two. This mutates application state and must be explicitly confirmed.',
      mutates: true,
      input: researchRunInput,
      output: resultSchema({ researchId: idSchema, taskId: idSchema }),
      handler: async (input) => {
        const constraints: Record<string, unknown> = {};
        if (input.targetProfitMargin !== undefined) {
          constraints['targetProfitMargin'] = input.targetProfitMargin;
        }
        if (input.competitionPreference !== undefined) {
          constraints['competitionPreference'] = input.competitionPreference;
        }
        if (input.timeRange !== undefined) {
          constraints['timeRange'] = input.timeRange;
        }
        const run = services.runs.create({
          objective: input.goal,
          platforms: input.platforms,
          markets: input.markets ?? [],
          constraints,
        });
        const task = await services.research.create({
          goal: input.goal,
          platforms: input.platforms,
          ...(input.targetProfitMargin === undefined
            ? {}
            : { targetProfitMargin: input.targetProfitMargin }),
          ...(input.competitionPreference === undefined
            ? {}
            : { competitionPreference: input.competitionPreference }),
          ...(input.timeRange === undefined ? {} : { timeRange: input.timeRange }),
        });
        await services.research.start(task.id);
        const linked = services.runs.linkTask(run.id, task.id);
        return {
          status: 'ok' as const,
          warnings: linked ? [] : [`research run "${run.id}" was not found; task is unlinked`],
          evidenceIds: [],
          researchId: run.id,
          taskId: task.id,
        };
      },
    }),

    defineTool({
      name: 'cancel_research',
      description:
        'Cancel the persisted research task linked to a research run. This mutates application state and must be explicitly confirmed.',
      mutates: true,
      input: z.object({ researchId: idSchema }),
      output: resultSchema({ taskId: idSchema.optional(), task: ResearchTaskSchema.optional() }),
      handler: async (input) => {
        const taskId = services.runs.listTaskIds(input.researchId)[0];
        if (taskId === undefined) {
          return unsupported([
            `no research task is linked to research run "${input.researchId}"; nothing to cancel`,
          ]);
        }
        const task = await services.research.cancel(taskId);
        return {
          status: 'ok' as const,
          warnings: [],
          evidenceIds: [],
          taskId: task.id,
          task,
        };
      },
    }),

    defineTool({
      name: 'get_research_context',
      description:
        'Read the research blackboard: run, coverage, unknowns, gaps with next tool affordances, artifacts, notes and budget. Call this before planning.',
      mutates: false,
      input: z.object({ researchId: idSchema }),
      output: resultSchema({ ...ResearchContextSchema.shape }),
      handler: (input) => {
        const context = services.runs.getContext(input.researchId);
        return {
          status: 'ok' as const,
          warnings: [],
          evidenceIds: uniqueStrings(context.artifacts.flatMap((artifact) => artifact.evidenceIds)),
          ...context,
        };
      },
    }),

    defineTool({
      name: 'check_research',
      description:
        'Run the research critic over current coverage, artifacts and notes. Error findings block publish until the artifact is refreshed.',
      mutates: false,
      input: z.object({ researchId: idSchema }),
      output: resultSchema({ ...ResearchCriticReportSchema.shape }),
      handler: (input) => {
        const report = services.runs.review(input.researchId);
        const context = services.runs.getContext(input.researchId);
        return {
          status: 'ok' as const,
          warnings: [],
          evidenceIds: uniqueStrings(context.artifacts.flatMap((artifact) => artifact.evidenceIds)),
          ...report,
        };
      },
    }),

    defineTool({
      name: 'note_finding',
      description:
        'Append a hypothesis, finding, constraint or decision to the research blackboard. This is an automatic run-class tool: it records notes only and never changes external state.',
      mutates: false,
      input: z.object({
        researchId: idSchema,
        kind: z.enum(['hypothesis', 'finding', 'constraint', 'decision']),
        content: z.string().min(1),
        evidenceIds: z.array(idSchema).optional(),
      }),
      output: resultSchema({ note: ResearchRunNoteSchema }),
      handler: (input) => {
        const note = services.runs.note(
          input.researchId,
          input.kind,
          input.content,
          input.evidenceIds ?? [],
        );
        return {
          status: 'ok' as const,
          warnings: [],
          evidenceIds: uniqueStrings(note.evidenceIds),
          note,
        };
      },
    }),

    defineTool({
      name: 'finalize_research',
      description:
        'Publish the research report. Returns the raw publish result (status, report, confidence, unknowns, next data and findings) so the loop can stop on a successful publish; a contract refusal returns status "unsupported" with the blocking findings.',
      mutates: false,
      input: z.object({
        researchId: idSchema,
        allowInconclusive: z.boolean().optional(),
      }),
      output: z.union([ResearchPublishResultSchema, baseResultSchema]),
      handler: async (input) => {
        try {
          return await services.runs.finalize(input.researchId, {
            allowInconclusive: input.allowInconclusive ?? false,
          });
        } catch (error) {
          if (error instanceof AppError && error.code === 'CONTRACT_REFUSED') {
            return unsupported(refusalWarnings(error));
          }
          throw error;
        }
      },
    }),
  ];
}
