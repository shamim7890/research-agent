# Research Chat Agent

An autonomous, conversational web-research agent built with **Next.js**, **Groq (Llama 3.3 70B)**, **Serper**, and **Firecrawl**. It follows a **ReAct-style loop** — search, scrape, reason, repeat — to answer user questions with cited, up-to-date sources, all inside a persistent, follow-up-aware chat interface.

## How it works

Every user message is handled by an autonomous agent loop (`runResearchAgent`) rather than a single LLM call:

1. The agent receives the conversation history and the latest message.
2. On each turn, it asks the LLM to choose **one** of three actions:
   - `search` — query the web via Serper
   - `scrape` — fetch and read the full content of a specific URL via Firecrawl
   - `answer` — respond to the user with a final, cited answer
3. The result of each action (a search result list or scraped page content) becomes an **observation**, which is fed back into the next decision.
4. This repeats for up to `MAX_STEPS` turns, or until the agent chooses to answer.
5. If the agent runs out of steps without answering, a fallback call forces a best-effort final answer from whatever was gathered — the user is never left with an empty response.

The full reasoning trace (thoughts, actions, observations) is returned alongside the answer and can be expanded in the UI, so you can see exactly how the agent arrived at its response.

## Features

- **Conversational memory** — follow-up questions like _"what about in Europe?"_ are resolved using recent chat history, not treated as standalone queries.
- **Transparent reasoning** — every assistant message can expand into its full step-by-step trace (thought → action → observation).
- **Cited sources** — answers reference sources with `[1]`, `[2]`-style inline citations, backed by clickable source cards.
- **Resilient by design** — retries with exponential backoff and jitter on transient failures (timeouts, 429s, 5xx) across all three external APIs, with `Retry-After` header support.
- **Self-correcting agent** — automatically recovers from malformed LLM output, prevents scraping URLs not surfaced by a search this turn, and nudges the agent away from repeating the same action indefinitely.
- **Fails gracefully** — scraping errors are captured as data (not thrown exceptions), so a single bad page never derails the whole research turn.

## Tech stack

| Layer        | Technology                         |
| ------------ | ---------------------------------- |
| Framework    | Next.js (App Router, Node runtime) |
| Language     | TypeScript (strict, no `any`)      |
| UI           | React, Tailwind CSS                |
| LLM          | Groq — `llama-3.3-70b-versatile`   |
| Web search   | Serper (Google Search API)         |
| Web scraping | Firecrawl                          |

## Project structure

```
types/
  research.ts       Source, request/response/error shapes for research results
  agent.ts           Agent decision & step types (thought, action, observation)
  chat.ts             Chat message & request/response shapes

lib/
  retry.ts             Shared retry/backoff utility used by all API wrappers
  groq.ts               Groq chat completions client
  serper.ts             Serper web search client
  firecrawl.ts         Firecrawl page-scraping client
  agent.ts               The ReAct agent loop (runResearchAgent)

app/
  api/agent/route.ts   POST endpoint that runs the agent and returns the result
  page.tsx                Chat UI (message list, reasoning trace, source cards)
```

## Getting started

### Prerequisites

- Node.js 18+
- API keys for:
  - [Groq](https://console.groq.com) — LLM inference
  - [Serper](https://serper.dev) — web search
  - [Firecrawl](https://firecrawl.dev) — web scraping

### Installation

```bash
git clone https://github.com/<your-username>/<your-repo>.git
cd <your-repo>
npm install
```

### Environment variables

Create a `.env.local` file in the project root:

```env
GROQ_API_KEY=your_groq_api_key
SERPER_API_KEY=your_serper_api_key
FIRECRAWL_API_KEY=your_firecrawl_api_key
```

### Run locally

```bash
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000).

## API

### `POST /api/agent`

**Request body**

```json
{
  "history": [
    { "role": "user", "content": "What is Firecrawl?" },
    { "role": "assistant", "content": "Firecrawl is a web scraping API..." }
  ],
  "message": "How does it compare to Serper?"
}
```

**Response body**

```json
{
  "answer": "Firecrawl and Serper serve different purposes... [1][2]",
  "sources": [
    {
      "id": 1,
      "title": "Firecrawl Docs",
      "url": "https://...",
      "snippet": "..."
    }
  ],
  "steps": [
    {
      "stepNumber": 1,
      "thought": "I should search for a direct comparison.",
      "action": "search",
      "actionInput": "Firecrawl vs Serper",
      "observation": "1. ... \n2. ..."
    }
  ]
}
```

**Error response**

```json
{ "error": "Message is required" }
```

## Configuration

Key tunable constants live in `lib/agent.ts`, `lib/groq.ts`, `lib/serper.ts`, and `lib/firecrawl.ts`:

| Constant                      | Location                                           | Purpose                                       |
| ----------------------------- | -------------------------------------------------- | --------------------------------------------- |
| `MAX_STEPS`                   | `lib/agent.ts`                                     | Max agent iterations per user message         |
| `MAX_HISTORY_TURNS`           | `lib/agent.ts`                                     | How many past turns are included as context   |
| `MAX_OBSERVATION_LENGTH`      | `lib/agent.ts`                                     | Truncation length for each step's observation |
| `MAX_DECISION_PARSE_ATTEMPTS` | `lib/agent.ts`                                     | Retries for malformed LLM JSON output         |
| `MAX_CONTENT_LENGTH`          | `lib/firecrawl.ts`                                 | Truncation length for scraped page content    |
| `*_TIMEOUT_MS`                | `lib/groq.ts`, `lib/serper.ts`, `lib/firecrawl.ts` | Per-request timeout for each external API     |
| `*_MAX_ATTEMPTS`              | `lib/groq.ts`, `lib/serper.ts`, `lib/firecrawl.ts` | Retry attempts for each external API          |

## Reliability notes

- All external API calls (Groq, Serper, Firecrawl) use exponential backoff with jitter, retrying only on transient failures (`408`, `429`, `5xx`) and honoring `Retry-After` headers where present.
- Firecrawl failures are returned as structured data (`{ error: string }`) rather than thrown, so a single failed scrape never aborts an in-progress research turn.
- The agent validates that any URL it tries to scrape was actually surfaced by a search earlier in the same turn, preventing wasted scrape calls on hallucinated URLs.
- If the LLM returns malformed JSON for a decision, the agent retries once with a corrective prompt before giving up on that step.
- If the agent exhausts all steps without producing an answer, a fallback call synthesizes a best-effort response from whatever was gathered, so the user always receives a reply.

## Roadmap

- [ ] Persist conversations (database-backed chat history)
- [ ] Stream agent steps and tokens to the client in real time
- [ ] Rate limiting on `/api/agent`
- [ ] Configurable LLM provider/model
- [ ] Automated tests for the agent loop and API wrappers

## License

MIT — feel free to use, modify, and build on this project.
