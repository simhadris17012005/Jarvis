import { NextResponse } from "next/server";

const OLLAMA_URL = "http://127.0.0.1:11434/api/chat";
const MODEL = "gemma3";

export async function POST(request: Request) {
  try {
    const body = await request.json();

    const response = await fetch(OLLAMA_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        messages: body.messages ?? [],
        stream: true,
        options: {
          temperature: 0.4,
        },
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();

      return NextResponse.json(
        {
          error: "Ollama request failed",
          details: errorText,
        },
        {
          status: response.status,
        }
      );
    }

    if (!response.body) {
      return NextResponse.json(
        {
          error: "Ollama returned no response body",
        },
        {
          status: 500,
        }
      );
    }

    return new Response(response.body, {
      status: 200,
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    console.error("[ollama]", error);

    return NextResponse.json(
      {
        error: "Could not connect to Ollama",
        details:
          error instanceof Error
            ? error.message
            : String(error),
      },
      {
        status: 500,
      }
    );
  }
}