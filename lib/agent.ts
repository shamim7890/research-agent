import { searchSerper, type SerperOrganicResult } from "@/lib/serper";
import { scrapePage } from "@/lib/firecrawl";
import { callGroq, type GroqMessage } from "@/lib/groq";
import type { ResearchSource } from "@/types/research";
import type { AgentDecision, AgentStep } from "@/types/agent";
import type { ChatHistoryItem } from "@/types/chat";

const MAX_STEPS = 6;
const MAX_OBSERVATION_LENGTH = 3000;
const MAX_HISTORY_TURNS = 6;
const MAX_DECISION_PARSE_ATTEMPTS = 2;
const REPEATED_ACTION_HINT_THRESHOLD = 3;

function buildSystemPrompt(): string {
  return [
    "You are an autonomous web research agent operating inside an ongoing conversation.",
    "You can take one of these actions on each turn:",
    '- "search": look up information on the web. actionInput = the search query string.',
    '- "scrape": visit a specific URL to read its full content. actionInput = the exact URL.',
    '- "answer": give your final answer to the user\'s latest message. actionInput = the complete answer text, including inline citations like [1], [2] referring to sources gathered in this turn.',
    "",
    "Rules:",
    "- Use the conversation history to understand follow-up questions (e.g. 'what about in Europe?' refers back to the previous topic).",
    "- If the conversation history already contains enough information to answer, or the message is conversational (greeting, clarification, opinion) and doesn't need fresh facts, choose \"answer\" immediately without searching.",
    "- Only scrape URLs that appeared in a search observation from THIS turn.",
    "- Do not repeat the exact same search query or scrape the same URL twice in this turn.",
    "- Respond with ONLY a JSON object, no markdown fences, no extra text, in this exact shape:",
    '{"thought": string, "action": "search" | "scrape" | "answer", "actionInput": string}',
  ].join("\n");
}

function buildHistoryBlock(history: ChatHistoryItem[]): string {
  const recent = history.slice(-MAX_HISTORY_TURNS);
  if (recent.length === 0) return "No prior conversation.";
  return recent
    .map((item) => `${item.role === "user" ? "User" : "Assistant"}: ${item.content}`)
    .join("\n");
}

function buildScratchpad(steps: AgentStep[]): string {
  return steps
    .map((step) =>
      [
        `Step ${step.stepNumber}:`,
        `Thought: ${step.thought}`,
        `Action: ${step.action}(${step.actionInput})`,
        `Observation: ${step.observation}`,
      ].join("\n")
    )
    .join("\n\n");
}

function parseDecision(raw: string): AgentDecision {
  const cleaned = raw.replace(/```json/g, "").replace(/```/g, "").trim();
  const parsed = JSON.parse(cleaned) as Partial<AgentDecision>;

  if (
    !parsed.action ||
    !parsed.actionInput ||
    (parsed.action !== "search" && parsed.action !== "scrape" && parsed.action !== "answer")
  ) {
    throw new Error("Agent returned an invalid decision shape");
  }

  return {
    thought: parsed.thought ?? "",
    action: parsed.action,
    actionInput: parsed.actionInput,
  };
}

/**
 * If the agent has repeated the same action type several turns in a row,
 * nudge it toward answering or trying something different instead of
 * silently burning through MAX_STEPS.
 */
function buildDiversityHint(steps: AgentStep[]): string {
  const recentActions = steps.slice(-REPEATED_ACTION_HINT_THRESHOLD).map((step) => step.action);
  const allSameAction =
    recentActions.length === REPEATED_ACTION_HINT_THRESHOLD &&
    recentActions.every((action) => action === recentActions[0]);

  if (!allSameAction) return "";

  if (recentActions[0] === "search") {
    return `Hint: you have searched ${REPEATED_ACTION_HINT_THRESHOLD} times in a row without scraping or answering. If you have enough information, answer now; otherwise scrape one of the most promising URLs instead of searching again.`;
  }

  if (recentActions[0] === "scrape") {
    return `Hint: you have scraped ${REPEATED_ACTION_HINT_THRESHOLD} pages in a row. If you now have enough information, answer the user instead of scraping further.`;
  }

  return "";
}

async function decideNextStep(
  question: string,
  historyBlock: string,
  scratchpad: string,
  diversityHint: string
): Promise<AgentDecision> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= MAX_DECISION_PARSE_ATTEMPTS; attempt++) {
    const correctionNote =
      attempt > 1
        ? "\n\nYour previous response could not be parsed as valid JSON in the required shape. Respond with ONLY the JSON object, no markdown fences, no commentary."
        : "";

    const messages: GroqMessage[] = [
      { role: "system", content: buildSystemPrompt() },
      {
        role: "user",
        content:
          [
            `Conversation so far:\n${historyBlock}`,
            `Latest user message: ${question}`,
            scratchpad ? `Steps taken this turn:\n${scratchpad}` : "This is your first step this turn.",
            diversityHint,
            "What is your next action?",
          ]
            .filter((part) => part.length > 0)
            .join("\n\n") + correctionNote,
      },
    ];

    try {
      const raw = await callGroq(messages);
      return parseDecision(raw);
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Failed to obtain a valid agent decision");
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}...` : text;
}

function formatSearchObservation(results: SerperOrganicResult[]): string {
  if (results.length === 0) return "No results found.";
  return results.map((r, i) => `${i + 1}. ${r.title} - ${r.link}\n   ${r.snippet}`).join("\n");
}

export async function runResearchAgent(
  question: string,
  history: ChatHistoryItem[] = []
): Promise<{
  steps: AgentStep[];
  finalAnswer: string;
  sources: ResearchSource[];
}> {
  const steps: AgentStep[] = [];
  const sources: ResearchSource[] = [];
  const knownUrls = new Set<string>(); // every URL surfaced by a search this turn
  const visited = new Set<string>(); // URLs already scraped this turn
  let sourceCounter = 0;
  let finalAnswer = "";

  const historyBlock = buildHistoryBlock(history);

  for (let i = 0; i < MAX_STEPS; i++) {
    const scratchpad = buildScratchpad(steps);
    const diversityHint = buildDiversityHint(steps);
    let decision: AgentDecision;

    try {
      decision = await decideNextStep(question, historyBlock, scratchpad, diversityHint);
    } catch {
      // Decision-making failed even after a retry — stop and fall through
      // to the fallback answer below rather than crashing the request.
      break;
    }

    if (decision.action === "answer") {
      finalAnswer = decision.actionInput;
      steps.push({
        stepNumber: i + 1,
        thought: decision.thought,
        action: decision.action,
        actionInput: decision.actionInput,
        observation: "Final answer provided.",
      });
      break;
    }

    let observation = "";

    if (decision.action === "search") {
      try {
        const results = await searchSerper(decision.actionInput, 5);
        results.forEach((r) => {
          knownUrls.add(r.link);
          if (!visited.has(r.link)) {
            sourceCounter += 1;
            sources.push({ id: sourceCounter, title: r.title, url: r.link, snippet: r.snippet });
          }
        });
        observation = formatSearchObservation(results);
      } catch (err) {
        observation = `Search failed: ${err instanceof Error ? err.message : "unknown error"}`;
      }
    } else {
      const url = decision.actionInput;
      if (visited.has(url)) {
        observation = "Already scraped this URL. Choose a different action.";
      } else if (!knownUrls.has(url)) {
        observation =
          "That URL did not appear in any search result from this turn. Search for it first, or scrape a URL already gathered as a source.";
      } else {
        visited.add(url);
        const page = await scrapePage(url);
        observation = page.error
          ? `Failed to scrape: ${page.error}`
          : truncate(page.content, MAX_OBSERVATION_LENGTH);
      }
    }

    steps.push({
      stepNumber: i + 1,
      thought: decision.thought,
      action: decision.action,
      actionInput: decision.actionInput,
      observation: truncate(observation, MAX_OBSERVATION_LENGTH),
    });
  }

  if (!finalAnswer) {
    const scratchpad = buildScratchpad(steps);
    const fallback: GroqMessage[] = [
      {
        role: "system",
        content:
          "You are a research assistant in an ongoing conversation. Based on the conversation history and this turn's research steps, give the best possible final answer to the latest user message. Cite sources using [1], [2] matching the order they appeared this turn.",
      },
      {
        role: "user",
        content: `Conversation so far:\n${historyBlock}\n\nLatest user message: ${question}\n\nResearch steps this turn:\n${scratchpad}\n\nProvide your final answer now.`,
      },
    ];

    try {
      finalAnswer = await callGroq(fallback);
    } catch {
      finalAnswer =
        "I wasn't able to finish researching this question due to a temporary technical issue. Please try asking again in a moment.";
    }
  }

  return { steps, finalAnswer, sources };
}