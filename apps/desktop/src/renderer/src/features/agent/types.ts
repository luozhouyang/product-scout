import type { UIMessage } from 'ai';

export type AgentPlanStep = {
  id: string;
  name: string;
  tool: string;
  status?: string;
};

export type AgentDataParts = {
  plan: { planId: string; steps: AgentPlanStep[] };
  evidence: { ids: string[]; summary?: string };
};

export type AgentUIMessage = UIMessage<
  { createdAt?: number; model?: string; totalTokens?: number },
  AgentDataParts
>;
