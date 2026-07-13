import {
  withRetry,
  RetryableHttpError,
  isRetryableHttpStatus,
  parseRetryAfterHeader,
} from "@/lib/retry";

export interface SerperOrganicResult {
  title: string;
  link: string;
  snippet: string;
  position: number;
}

interface SerperApiResponse {
  organic?: SerperOrganicResult[];
}

const SERPER_TIMEOUT_MS = 15000;
const SERPER_MAX_ATTEMPTS = 3;

export async function searchSerper(
  query: string,
  numResults: number = 5
): Promise<SerperOrganicResult[]> {
  const apiKey = process.env.SERPER_API_KEY;
  if (!apiKey) {
    throw new Error("SERPER_API_KEY is not set");
  }

  return withRetry(
    async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), SERPER_TIMEOUT_MS);

      let response: Response;
      try {
        response = await fetch("https://google.serper.dev/search", {
          method: "POST",
          headers: {
            "X-API-KEY": apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ q: query, num: numResults }),
          signal: controller.signal,
        });
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          throw new RetryableHttpError("Serper request timed out", 408);
        }
        throw err;
      } finally {
        clearTimeout(timeout);
      }

      if (!response.ok) {
        const retryAfterMs = parseRetryAfterHeader(response.headers.get("retry-after"));
        throw new RetryableHttpError(
          `Serper API error: ${response.status} ${response.statusText}`,
          response.status,
          retryAfterMs
        );
      }

      const data = (await response.json()) as SerperApiResponse;
      return data.organic ?? [];
    },
    {
      maxAttempts: SERPER_MAX_ATTEMPTS,
      isRetryable: (err) => err instanceof RetryableHttpError && isRetryableHttpStatus(err.status),
      getRetryAfterMs: (err) => (err instanceof RetryableHttpError ? err.retryAfterMs : null),
    }
  );
}