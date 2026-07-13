import {
  withRetry,
  RetryableHttpError,
  isRetryableHttpStatus,
  parseRetryAfterHeader,
} from "@/lib/retry";

export interface GroqMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface GroqChoice {
  message: {
    role: string;
    content: string;
  };
}

interface GroqChatResponse {
  choices: GroqChoice[];
}

interface GroqErrorResponse {
  error?: {
    message?: string;
  };
}

const GROQ_TIMEOUT_MS = 20000;
const GROQ_MAX_ATTEMPTS = 3;

export async function callGroq(messages: GroqMessage[]): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not set");
  }

  return withRetry(
    async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), GROQ_TIMEOUT_MS);

      let response: Response;
      try {
        response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "llama-3.3-70b-versatile",
            messages,
            temperature: 0.3,
            max_tokens: 1500,
          }),
          signal: controller.signal,
        });
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          throw new RetryableHttpError("Groq request timed out", 408);
        }
        throw err;
      } finally {
        clearTimeout(timeout);
      }

      if (!response.ok) {
        const retryAfterMs = parseRetryAfterHeader(response.headers.get("retry-after"));
        let detail = response.statusText;
        try {
          const errorBody = (await response.json()) as GroqErrorResponse;
          detail = errorBody.error?.message ?? detail;
        } catch {
          // Body wasn't JSON — keep statusText as the detail.
        }
        throw new RetryableHttpError(
          `Groq API error: ${response.status} ${detail}`,
          response.status,
          retryAfterMs
        );
      }

      const data = (await response.json()) as GroqChatResponse;
      const content = data.choices[0]?.message?.content;
      if (!content) {
        throw new Error("Groq returned an empty response");
      }

      return content;
    },
    {
      maxAttempts: GROQ_MAX_ATTEMPTS,
      isRetryable: (err) => err instanceof RetryableHttpError && isRetryableHttpStatus(err.status),
      getRetryAfterMs: (err) => (err instanceof RetryableHttpError ? err.retryAfterMs : null),
    }
  );
}