import type { ResearchSource } from "@/types/research";

export type AgentActionType = "search" | "scrape" | "answer";

export interface AgentDecision {
  thought: string;
  action: AgentActionType;
  actionInput: string;
}

export interface AgentStep {
  stepNumber: number;
  thought: string;
  action: AgentActionType;
  actionInput: string;
  observation: string;
}

export interface AgentRequestBody {
  query: string;
}

export interface AgentResponseBody {
  steps: AgentStep[];
  finalAnswer: string;
  sources: ResearchSource[];
}

export interface AgentErrorBody {
  error: string;
}