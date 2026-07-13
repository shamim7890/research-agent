import { NextRequest, NextResponse } from "next/server";
import { runResearchAgent } from "@/lib/agent";
import type { ChatRequestBody, ChatResponseBody, ChatErrorBody } from "@/types/chat";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(
  req: NextRequest
): Promise<NextResponse<ChatResponseBody | ChatErrorBody>> {
  try {
    const body = (await req.json()) as ChatRequestBody;
    const message = body.message?.trim();
    const history = Array.isArray(body.history) ? body.history : [];

    if (!message) {
      return NextResponse.json({ error: "Message is required" }, { status: 400 });
    }

    const result = await runResearchAgent(message, history);

    return NextResponse.json({
      answer: result.finalAnswer,
      sources: result.sources,
      steps: result.steps,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}