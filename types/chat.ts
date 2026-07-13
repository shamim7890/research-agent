import type { ResearchSource } from "@/types/research";
import type { AgentStep } from "@/types/agent";

export type ChatRole = "user" | "assistant";

export interface ChatHistoryItem {
  role: ChatRole;
  content: string;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  sources: ResearchSource[];
  steps: AgentStep[];
}

export interface ChatRequestBody {
  history: ChatHistoryItem[];
  message: string;
}

export interface ChatResponseBody {
  answer: string;
  sources: ResearchSource[];
  steps: AgentStep[];
}

export interface ChatErrorBody {
  error: string;
}