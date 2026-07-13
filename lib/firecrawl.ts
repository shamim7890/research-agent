import {
  withRetry,
  RetryableHttpError,
  isRetryableHttpStatus,
  parseRetryAfterHeader,
} from "@/lib/retry";

export interface ScrapedPage {
  url: string;
  title: string;
  content: string;
  error: string | null;
}

interface FirecrawlMetadata {
  title?: string;
}

interface FirecrawlScrapeData {
  markdown?: string;
  metadata?: FirecrawlMetadata;
}

interface FirecrawlScrapeResponse {
  success: boolean;
  data?: FirecrawlScrapeData;
  error?: string;
}

const MAX_CONTENT_LENGTH = 6000;
const FIRECRAWL_TIMEOUT_MS = 20000;
const FIRECRAWL_MAX_ATTEMPTS = 3;

export async function scrapePage(url: string): Promise<ScrapedPage> {
  const apiKey = process.env.FIRECRAWL_API_KEY;
  if (!apiKey) {
    return { url, title: "", content: "", error: "FIRECRAWL_API_KEY is not set" };
  }

  try {
    const scraped = await withRetry(
      async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), FIRECRAWL_TIMEOUT_MS);

        let response: Response;
        try {
          response = await fetch("https://api.firecrawl.dev/v1/scrape", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              url,
              formats: ["markdown"],
              onlyMainContent: true,
            }),
            signal: controller.signal,
          });
        } catch (err) {
          if (err instanceof Error && err.name === "AbortError") {
            throw new RetryableHttpError("Firecrawl request timed out", 408);
          }
          throw err;
        } finally {
          clearTimeout(timeout);
        }

        if (!response.ok) {
          const retryAfterMs = parseRetryAfterHeader(response.headers.get("retry-after"));
          throw new RetryableHttpError(
            `Firecrawl API error: ${response.status} ${response.statusText}`,
            response.status,
            retryAfterMs
          );
        }

        const data = (await response.json()) as FirecrawlScrapeResponse;

        if (!data.success || !data.data) {
          throw new Error(data.error ?? "Firecrawl returned no data");
        }

        return data.data;
      },
      {
        maxAttempts: FIRECRAWL_MAX_ATTEMPTS,
        isRetryable: (err) => err instanceof RetryableHttpError && isRetryableHttpStatus(err.status),
        getRetryAfterMs: (err) => (err instanceof RetryableHttpError ? err.retryAfterMs : null),
      }
    );

    const rawContent = scraped.markdown ?? "";
    const cleaned = rawContent.replace(/\s+/g, " ").trim().slice(0, MAX_CONTENT_LENGTH);
    const title = scraped.metadata?.title ?? "";

    return { url, title, content: cleaned, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown scraping error";
    return { url, title: "", content: "", error: message };
  }
}

export async function scrapePages(urls: string[]): Promise<ScrapedPage[]> {
  return Promise.all(urls.map((url) => scrapePage(url)));
}