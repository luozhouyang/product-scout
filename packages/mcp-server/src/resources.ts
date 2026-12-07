import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { McpServices } from './services.ts';

export const RESEARCH_RESOURCES = [
  {
    name: 'research-task',
    template: 'research://tasks/{id}',
    title: 'Research task',
    description:
      'One persisted research task with its steps and generated report records (application/json).',
  },
  {
    name: 'opportunity',
    template: 'opportunity://{id}',
    title: 'Opportunity',
    description:
      'One persisted opportunity with its latest scores and linked evidence ids (application/json).',
  },
  {
    name: 'report',
    template: 'report://{id}',
    title: 'Research report',
    description:
      'One persisted report record with its linked opportunities and evidence ids (application/json).',
  },
] as const;

function readId(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  const id = raw?.trim() ?? '';
  if (id.length === 0) {
    throw new Error('resource id is required');
  }
  return id;
}

function json(uri: URL, payload: unknown) {
  return {
    contents: [
      {
        uri: uri.href,
        mimeType: 'application/json',
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

/**
 * Registers the three §13.1 resources on an MCP server.
 *
 * Reads are composed from application services only; a missing row is an MCP
 * error rather than an empty payload, so a client can distinguish "not found"
 * from "found and empty".
 */
export function registerResources(server: McpServer, services: McpServices): void {
  server.registerResource(
    'research-task',
    new ResourceTemplate('research://tasks/{id}', { list: undefined }),
    {
      title: 'Research task',
      description: RESEARCH_RESOURCES[0].description,
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const taskId = readId(variables['id']);
      const task = services.research.get(taskId);
      if (task === undefined) {
        throw new Error(`research task not found: ${taskId}`);
      }
      return json(uri, {
        task,
        steps: services.research.steps(taskId),
        reports: services.reports.listReports(taskId),
      });
    },
  );

  server.registerResource(
    'opportunity',
    new ResourceTemplate('opportunity://{id}', { list: undefined }),
    {
      title: 'Opportunity',
      description: RESEARCH_RESOURCES[1].description,
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const opportunityId = readId(variables['id']);
      const opportunity = services.opportunities.findById(opportunityId);
      if (opportunity === undefined) {
        throw new Error(`opportunity not found: ${opportunityId}`);
      }
      return json(uri, {
        opportunity,
        scores: services.opportunities.listScores(opportunityId),
        evidence: services.opportunities.listEvidence(opportunityId),
      });
    },
  );

  server.registerResource(
    'report',
    new ResourceTemplate('report://{id}', { list: undefined }),
    {
      title: 'Research report',
      description: RESEARCH_RESOURCES[2].description,
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      const reportId = readId(variables['id']);
      const report = services.reports.findReport(reportId);
      if (report === undefined) {
        throw new Error(`report not found: ${reportId}`);
      }
      return json(uri, {
        report,
        opportunities: report.opportunityIds
          .map((id) => services.opportunities.findById(id))
          .filter((opportunity) => opportunity !== undefined),
        evidence: services.evidence.findByIds(report.evidenceIds),
      });
    },
  );
}
