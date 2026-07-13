"use client";

import { useState, useRef, useEffect, JSX } from "react";
import type { ChatMessage, ChatHistoryItem, ChatResponseBody, ChatErrorBody } from "@/types/chat";

type RequestState = "idle" | "loading" | "error";

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export default function ChatPage(): JSX.Element {
  const [input, setInput] = useState<string>("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<RequestState>("idle");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [expandedTrace, setExpandedTrace] = useState<Set<string>>(new Set());
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  const toggleTrace = (id: string): void => {
    setExpandedTrace((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSend = async (): Promise<void> => {
    const text = input.trim();
    if (!text || status === "loading") return;

    const userMessage: ChatMessage = {
      id: generateId(),
      role: "user",
      content: text,
      sources: [],
      steps: [],
    };

    const historyForRequest: ChatHistoryItem[] = messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setStatus("loading");
    setErrorMessage("");

    try {
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ history: historyForRequest, message: text }),
      });

      const data = (await response.json()) as ChatResponseBody | ChatErrorBody;

      if (!response.ok || "error" in data) {
        const message = "error" in data ? data.error : "Something went wrong";
        setErrorMessage(message);
        setStatus("error");
        return;
      }

      const assistantMessage: ChatMessage = {
        id: generateId(),
        role: "assistant",
        content: data.answer,
        sources: data.sources,
        steps: data.steps,
      };

      setMessages((prev) => [...prev, assistantMessage]);
      setStatus("idle");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Network error";
      setErrorMessage(message);
      setStatus("error");
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void handleSend();
    }
  };

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100 flex flex-col items-center px-4 py-8">
      <div className="w-full max-w-2xl flex flex-col h-[calc(100vh-4rem)]">
        <div className="flex flex-col gap-1 text-center pb-6">
          <h1 className="text-2xl font-semibold tracking-tight">Research Chat</h1>
          <p className="text-neutral-400 text-sm">
            Ask questions, then follow up — the agent remembers the conversation.
          </p>
        </div>

        <div className="flex-1 overflow-y-auto flex flex-col gap-5 pb-4">
          {messages.length === 0 && (
            <div className="text-center text-neutral-600 text-sm mt-20">
              Start by asking a question below.
            </div>
          )}

          {messages.map((message) => (
            <div
              key={message.id}
              className={`flex flex-col gap-2 ${
                message.role === "user" ? "items-end" : "items-start"
              }`}
            >
              <div
                className={`max-w-[85%] rounded-lg px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  message.role === "user"
                    ? "bg-neutral-100 text-neutral-900"
                    : "bg-neutral-900/60 border border-neutral-800 text-neutral-100"
                }`}
              >
                {message.content}
              </div>

              {message.role === "assistant" && message.steps.length > 0 && (
                <button
                  onClick={() => toggleTrace(message.id)}
                  className="text-xs text-neutral-500 hover:text-neutral-300 transition-colors px-1"
                >
                  {expandedTrace.has(message.id) ? "Hide reasoning steps" : "Show reasoning steps"}
                </button>
              )}

              {message.role === "assistant" && expandedTrace.has(message.id) && (
                <div className="w-full max-w-[85%] flex flex-col gap-2">
                  {message.steps.map((step) => (
                    <div
                      key={step.stepNumber}
                      className="rounded-lg border border-neutral-800 px-3 py-2 text-xs text-neutral-400"
                    >
                      <span className="text-neutral-500">
                        Step {step.stepNumber} · {step.action}
                      </span>
                      <p className="mt-1 text-neutral-400">{step.thought}</p>
                    </div>
                  ))}
                </div>
              )}

              {message.role === "assistant" && message.sources.length > 0 && (
                <div className="w-full max-w-[85%] flex flex-col gap-1.5">
                  {message.sources.map((source) => (
                      <a
                      key={source.id}
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-lg border border-neutral-800 px-3 py-2 text-xs hover:border-neutral-600 transition-colors"
                    >
                      <span className="text-neutral-500">[{source.id}] </span>
                      <span className="text-neutral-300">{source.title}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          ))}

          {status === "loading" && (
            <div className="flex flex-col gap-2 items-start max-w-[85%]">
              <div className="rounded-lg border border-neutral-800 bg-neutral-900/60 px-4 py-3 flex gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-neutral-500 animate-bounce [animation-delay:-0.3s]" />
                <span className="w-1.5 h-1.5 rounded-full bg-neutral-500 animate-bounce [animation-delay:-0.15s]" />
                <span className="w-1.5 h-1.5 rounded-full bg-neutral-500 animate-bounce" />
              </div>
            </div>
          )}

          {status === "error" && (
            <div className="rounded-lg border border-red-900 bg-red-950/40 px-4 py-3 text-sm text-red-300 max-w-[85%]">
              {errorMessage}
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        <div className="flex gap-2 pt-3 border-t border-neutral-900">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask a question... (Shift+Enter for new line)"
            rows={1}
            className="flex-1 resize-none rounded-lg bg-neutral-900 border border-neutral-800 px-4 py-3 text-sm outline-none focus:border-neutral-600 placeholder:text-neutral-500"
          />
          <button
            onClick={() => void handleSend()}
            disabled={status === "loading" || !input.trim()}
            className="rounded-lg bg-neutral-100 text-neutral-900 px-5 py-3 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed hover:bg-white transition-colors"
          >
            Send
          </button>
        </div>
      </div>
    </main>
  );
}