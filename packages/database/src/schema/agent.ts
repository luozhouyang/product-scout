import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const agentSessions = sqliteTable(
  'agent_sessions',
  {
    id: text('id').primaryKey(),
    goal: text('goal').notNull(),
    status: text('status').notNull(),
    planId: text('plan_id'),
    metadataJson: text('metadata_json').notNull().default('{}'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at'),
  },
  (table) => [
    index('idx_agent_sessions_status').on(table.status),
    index('idx_agent_sessions_created_at').on(table.createdAt),
  ],
);

export const agentMessages = sqliteTable(
  'agent_messages',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id').notNull(),
    role: text('role').notNull(),
    content: text('content').notNull(),
    toolCallId: text('tool_call_id'),
    partsJson: text('parts_json'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_agent_messages_session').on(table.sessionId, table.createdAt),
    index('idx_agent_messages_tool_call').on(table.toolCallId),
  ],
);

export const agentToolCalls = sqliteTable(
  'agent_tool_calls',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id').notNull(),
    tool: text('tool').notNull(),
    /** External MCP tool provenance; null for built-in tools. */
    serverId: text('server_id'),
    originalTool: text('original_tool'),
    inputJson: text('input_json').notNull().default('{}'),
    outputJson: text('output_json'),
    status: text('status').notNull(),
    startedAt: text('started_at'),
    completedAt: text('completed_at'),
    error: text('error'),
    evidenceIdsJson: text('evidence_ids_json').notNull().default('[]'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_agent_tool_calls_session').on(table.sessionId, table.createdAt),
    index('idx_agent_tool_calls_status').on(table.status),
    index('idx_agent_tool_calls_tool').on(table.tool),
  ],
);

export const skillExecutions = sqliteTable(
  'skill_executions',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id'),
    skillId: text('skill_id').notNull(),
    inputJson: text('input_json').notNull().default('{}'),
    outputJson: text('output_json'),
    status: text('status').notNull(),
    startedAt: text('started_at'),
    completedAt: text('completed_at'),
    error: text('error'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('idx_skill_executions_session').on(table.sessionId),
    index('idx_skill_executions_skill').on(table.skillId),
    index('idx_skill_executions_status').on(table.status),
  ],
);
