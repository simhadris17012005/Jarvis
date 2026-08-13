import { NextResponse } from "next/server";
import {
  buildFridayMessages,
  parseFridayDecision,
} from "@/lib/fridayBrain";
import type { ChatMessage } from "@/lib/types";
import { executeTool } from "@/lib/tools";

const OLLAMA_URL =
  process.env.OLLAMA_URL ?? "http://127.0.0.1:11434/api/chat";

const OLLAMA_API_KEY = process.env.OLLAMA_API_KEY;
const MODEL = process.env.OLLAMA_MODEL ?? "gemma3:latest";

const REQUEST_TIMEOUT_MS = 180_000;

function isValidMessages(value: unknown): value is ChatMessage[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      (m) =>
        m &&
        typeof m === "object" &&
        typeof (m as ChatMessage).role === "string" &&
        typeof (m as ChatMessage).content === "string" &&
        (m as ChatMessage).content.trim().length > 0
    )
  );
}

async function askOllama(messages: ChatMessage[]): Promise<string> {
  const controller = new AbortController();

  const timeoutId = setTimeout(
    () => controller.abort(),
    REQUEST_TIMEOUT_MS
  );

  try {
    const headers: HeadersInit = {
      "Content-Type": "application/json",
    };

    if (OLLAMA_API_KEY) {
      headers.Authorization = `Bearer ${OLLAMA_API_KEY}`;
    }

    const response = await fetch(OLLAMA_URL, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: MODEL,
        messages,
        stream: false,
        options: {
          temperature: 0.4,
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorText = await response.text();

      throw new Error(
        `Ollama request failed (${response.status}): ${errorText}`
      );
    }

    const data = await response.json();

    return data?.message?.content ?? "";
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);

    if (!body || !isValidMessages(body.messages)) {
      return NextResponse.json(
        {
          error:
            "Invalid request: 'messages' must be a non-empty array of { role, content } objects.",
        },
        { status: 400 }
      );
    }

    /*
     * Friday is now the reasoning/tool-selection layer.
     */
    const fridayMessages = buildFridayMessages(body.messages);

    const rawFridayResponse = await askOllama(fridayMessages);

    if (!rawFridayResponse.trim()) {
      throw new Error("Friday returned an empty response.");
    }

    const decision = parseFridayDecision(rawFridayResponse);

    /*
     * Normal conversational answer.
     */
    if (decision.type === "answer") {
      return NextResponse.json({
        model: MODEL,
        message: {
          role: "assistant",
          content: decision.text,
        },
        tool: null,
      });
    }

    /*
     * Tool request.
     */
    const toolResult = await executeTool(
      decision.name,
      decision.args
    );

    if (!toolResult.success) {
      return NextResponse.json({
        model: MODEL,
        message: {
          role: "assistant",
          content: `I couldn't complete that request. ${toolResult.message}`,
        },
        tool: {
          name: decision.name,
          args: decision.args,
          result: toolResult,
        },
      });
    }

    /*
     * Browser-side actions are returned to the client.
     * The browser itself performs the action.
     */
    return NextResponse.json({
      model: MODEL,
      message: {
        role: "assistant",
        content: toolResult.message,
      },
      tool: {
        name: decision.name,
        args: decision.args,
        result: toolResult,
      },
    });
  } catch (error) {
    console.error("[jarvis] Friday/Ollama error:", error);

    if (error instanceof Error && error.name === "AbortError") {
      return NextResponse.json(
        {
          error: `Friday/Ollama did not respond within ${
            REQUEST_TIMEOUT_MS / 1000
          } seconds.`,
        },
        { status: 504 }
      );
    }

    return NextResponse.json(
      {
        error: "Could not connect to Friday/Ollama.",
        details:
          error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}
