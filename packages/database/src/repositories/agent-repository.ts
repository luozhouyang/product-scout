import { asc, eq } from 'drizzle-orm';

import type {
  AgentMessage,
  AgentSession,
  AgentToolCall,
  JsonObject,
} from '@product-intelligence/contracts';

import type { DatabaseClient } from '../client.ts';
import { agentMessages, agentSessions, agentToolCalls } from '../schema/index.ts';
import { nowIso, parseJson, stringifyJson } from './json.ts';

type AgentSessionRow = typeof agentSessions.$inferSelect;
type AgentMessageRow = typeof agentMessages.$inferSelect;
type AgentToolCallRow = typeof agentToolCalls.$inferSelect;

function toSession(row: AgentSessionRow): AgentSession {
  return {
    id: row.id,
    goal: row.goal,
    status: row.status as AgentSession['status'],
    ...(row.planId === null ? {} : { planId: row.planId }),
    createdAt: row.createdAt,
    ...(row.updatedAt === null ? {} : { updatedAt: row.updatedAt }),
    metadata: parseJson<JsonObject>(row.metadataJson, {}),
  };
}

function toMessage(row: AgentMessageRow): AgentMessage {
  return {
    id: row.id,
    sessionId: row.sessionId,
    role: row.role as AgentMessage['role'],
    content: row.content,
    ...(row.toolCallId === null ? {} : { toolCallId: row.toolCallId }),
    ...(row.partsJson === null ? {} : { parts: parseJson<unknown[]>(row.partsJson, []) }),
    createdAt: row.createdAt,
  };
}

function toToolCall(row: AgentToolCallRow): AgentToolCall {
  return {
    id: row.id,
    sessionId: row.sessionId,
    tool: row.tool,
    input: parseJson<unknown>(row.inputJson, {}),
    ...(row.outputJson === null ? {} : { output: parseJson<unknown>(row.outputJson, null) }),
    status: row.status as AgentToolCall['status'],
    ...(row.startedAt === null ? {} : { startedAt: row.startedAt }),
    ...(row.completedAt === null ? {} : { completedAt: row.completedAt }),
    ...(row.error === null ? {} : { error: row.error }),
    evidenceIds: parseJson<string[]>(row.evidenceIdsJson, []),
  };
}

export class AgentRepository {
  constructor(private readonly db: DatabaseClient) {}

  saveSession(session: AgentSession): void {
    this.db
      .insert(agentSessions)
      .values({
        id: session.id,
        goal: session.goal,
        status: session.status,
        planId: session.planId ?? null,
        metadataJson: stringifyJson(session.metadata),
        createdAt: session.createdAt,
        updatedAt: session.updatedAt ?? null,
      })
      .onConflictDoUpdate({
        target: agentSessions.id,
        set: {
          status: session.status,
          planId: session.planId ?? null,
          metadataJson: stringifyJson(session.metadata),
          updatedAt: session.updatedAt ?? nowIso(),
        },
      })
      .run();
  }

  listSessions(): AgentSession[] {
    return this.db
      .select()
      .from(agentSessions)
      .orderBy(asc(agentSessions.createdAt))
      .all()
      .map(toSession);
  }

  getSession(sessionId: string): AgentSession | undefined {
    const row = this.db.select().from(agentSessions).where(eq(agentSessions.id, sessionId)).get();
    return row === undefined ? undefined : toSession(row);
  }

  saveMessage(message: AgentMessage): void {
    const partsJson = message.parts === undefined ? null : stringifyJson(message.parts);
    this.db
      .insert(agentMessages)
      .values({
        id: message.id,
        sessionId: message.sessionId,
        role: message.role,
        content: message.content,
        toolCallId: message.toolCallId ?? null,
        partsJson,
        createdAt: message.createdAt,
      })
      .onConflictDoUpdate({
        target: agentMessages.id,
        set: {
          content: message.content,
          partsJson,
        },
      })
      .run();
  }

  listMessages(sessionId: string): AgentMessage[] {
    return this.db
      .select()
      .from(agentMessages)
      .where(eq(agentMessages.sessionId, sessionId))
      .orderBy(asc(agentMessages.createdAt))
      .all()
      .map(toMessage);
  }

  saveToolCall(call: AgentToolCall): void {
    this.db
      .insert(agentToolCalls)
      .values({
        id: call.id,
        sessionId: call.sessionId,
        tool: call.tool,
        inputJson: stringifyJson(call.input),
        outputJson: call.output === undefined ? null : stringifyJson(call.output),
        status: call.status,
        startedAt: call.startedAt ?? null,
        completedAt: call.completedAt ?? null,
        error: call.error ?? null,
        evidenceIdsJson: stringifyJson(call.evidenceIds),
        createdAt: call.startedAt ?? nowIso(),
      })
      .onConflictDoUpdate({
        target: agentToolCalls.id,
        set: {
          outputJson: call.output === undefined ? null : stringifyJson(call.output),
          status: call.status,
          completedAt: call.completedAt ?? null,
          error: call.error ?? null,
          evidenceIdsJson: stringifyJson(call.evidenceIds),
        },
      })
      .run();
  }

  listToolCalls(sessionId: string): AgentToolCall[] {
    return this.db
      .select()
      .from(agentToolCalls)
      .where(eq(agentToolCalls.sessionId, sessionId))
      .orderBy(asc(agentToolCalls.createdAt))
      .all()
      .map(toToolCall);
  }
}
