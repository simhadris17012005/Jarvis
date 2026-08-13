"use client";

import { useCallback, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { OrbState } from "@/lib/types";

interface OllamaSession {
  orbState: OrbState;
  active: boolean;
  connecting: boolean;
  error: string | null;
  activate: () => Promise<void>;
  deactivate: () => void;
  getLevel: () => number;
  notifySystem: (text: string) => void;
}

interface SpeechRecognitionResultLike {
  [index: number]: {
    transcript: string;
  };
}

interface SpeechRecognitionEventLike {
  results: {
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
  message?: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;

  start: () => void;
  stop: () => void;

  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
}

interface OllamaResponse {
  model?: string;
  message?: {
    role?: string;
    content?: string;
  };
  tool?: {
    name?: string;
    args?: Record<string, unknown>;
    result?: {
      success?: boolean;
      message?: string;
      data?: {
        action?: string;
        url?: string;
        query?: string;
      };
    };
  } | null;
  error?: string;
  details?: string;
}

export function useOllamaSession(): OllamaSession {
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [active, setActive] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const activeRef = useRef(false);
  const speakingRef = useRef(false);
  const processingRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  const upsertStreaming = useMutation(api.messages.upsertStreaming);
  const finalizeMessage = useMutation(api.messages.finalize);
  const logTimeline = useMutation(api.timeline.log);
  const setVoiceState = useMutation(api.voiceState.set);

  /*
   * ------------------------------------------------------------
   * Text To Speech
   * ------------------------------------------------------------
   */

  const resumeListeningAfterSpeech = useCallback(() => {
    speakingRef.current = false;

    if (!activeRef.current) {
      setOrbState("idle");
      return;
    }

    setOrbState("listening");

    window.setTimeout(() => {
      if (!activeRef.current) return;
      if (speakingRef.current) return;
      if (processingRef.current) return;

      try {
        recognitionRef.current?.start();
      } catch {
        // Recognition may already be running.
      }
    }, 200);
  }, []);

  const speak = useCallback(
    (text: string) => {
      const cleanText = text.trim();

      if (!cleanText) return;

      if (!("speechSynthesis" in window)) {
        console.warn("[jarvis] Speech synthesis is not supported.");
        return;
      }

      window.speechSynthesis.cancel();

      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore recognition stop race.
      }

      speakingRef.current = true;
      setOrbState("speaking");

      const utterance = new SpeechSynthesisUtterance(cleanText);

      utterance.lang = "en-US";
      utterance.rate = 0.95;
      utterance.pitch = 0.9;
      utterance.volume = 1;

      utterance.onend = resumeListeningAfterSpeech;
      utterance.onerror = resumeListeningAfterSpeech;

      window.speechSynthesis.speak(utterance);
    },
    [resumeListeningAfterSpeech]
  );

  /*
   * ------------------------------------------------------------
   * Browser Tool Actions
   * ------------------------------------------------------------
   */

  const executeBrowserTool = useCallback(
    (response: OllamaResponse): string | null => {
      const tool = response.tool;

      if (!tool) {
        return null;
      }

      const result = tool.result;

      if (!result?.success) {
        return (
          result?.message ??
          "I could not complete that action."
        );
      }

      const data = result.data;

      if (!data) {
        return result.message ?? "Action completed.";
      }

      /*
       * OPEN WEBSITE
       */
      if (data.action === "open_website") {
        const url = data.url?.trim();

        if (!url) {
          return "No website URL was provided.";
        }

        try {
          const opened = window.open(
            url,
            "_blank",
            "noopener,noreferrer"
          );

          if (!opened) {
            /*
             * Popup blockers may block window.open.
             * Falling back to same-tab navigation.
             */
            window.location.href = url;
          }

          return result.message ?? `Opening ${url}`;
        } catch (error) {
          console.error(
            "[jarvis] Failed to open website:",
            error
          );

          return `I could not open ${url}.`;
        }
      }

      /*
       * WEB SEARCH
       */
      if (data.action === "web_search") {
        const query = data.query?.trim();

        if (!query) {
          return "No search query was provided.";
        }

        const searchUrl =
          `https://www.google.com/search?q=${encodeURIComponent(query)}`;

        try {
          const opened = window.open(
            searchUrl,
            "_blank",
            "noopener,noreferrer"
          );

          if (!opened) {
            window.location.href = searchUrl;
          }

          return result.message ?? `Searching for ${query}`;
        } catch (error) {
          console.error(
            "[jarvis] Failed to open search:",
            error
          );

          return `I could not search for ${query}.`;
        }
      }

      /*
       * Other tools such as get_time/get_date currently
       * return their result directly from the API.
       */
      return result.message ?? "Action completed.";
    },
    []
  );

  /*
   * ------------------------------------------------------------
   * Ask Friday / Ollama
   * ------------------------------------------------------------
   */

  const askOllama = useCallback(
    async (text: string) => {
      const cleanText = text.trim();

      if (!cleanText) return;

      if (processingRef.current) {
        return;
      }

      processingRef.current = true;

      setError(null);
      setOrbState("thinking");

      const userItemId =
        `ollama-user-${crypto.randomUUID()}`;

      const assistantItemId =
        `ollama-assistant-${crypto.randomUUID()}`;

      const controller = new AbortController();

      abortControllerRef.current = controller;

      try {
        /*
         * --------------------------------------------------------
         * Save user message
         * --------------------------------------------------------
         */

        await upsertStreaming({
          itemId: userItemId,
          role: "user",
          text: cleanText,
        });

        await finalizeMessage({
          itemId: userItemId,
          role: "user",
          text: cleanText,
          interrupted: false,
        });

        void logTimeline({
          kind: "user_spoke",
          label: "User spoke",
          detail: cleanText.slice(0, 80),
        }).catch(() => {});

        /*
         * --------------------------------------------------------
         * Ask Friday
         * --------------------------------------------------------
         */

        const response = await fetch("/api/ollama/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            messages: [
              {
                role: "user",
                content: cleanText,
              },
            ],
          }),
          signal: controller.signal,
        });

        const rawText = await response.text();

        let data: OllamaResponse;

        try {
          data = JSON.parse(rawText);
        } catch {
          throw new Error(
            `Invalid response from Jarvis API: ${rawText.slice(
              0,
              500
            )}`
          );
        }

        if (!response.ok) {
          throw new Error(
            data.details ??
              data.error ??
              `Jarvis API failed (${response.status})`
          );
        }

        /*
         * --------------------------------------------------------
         * Handle browser/tool action
         * --------------------------------------------------------
         */

        let answer =
          data.message?.content?.trim() ?? "";

        const toolMessage = executeBrowserTool(data);

        /*
         * If a tool was executed, use its result as the
         * assistant's spoken response.
         */
        if (toolMessage) {
          answer = toolMessage;
        }

        if (!answer) {
          throw new Error(
            "Jarvis returned an empty response."
          );
        }

        /*
         * --------------------------------------------------------
         * Save assistant response
         * --------------------------------------------------------
         */

        await upsertStreaming({
          itemId: assistantItemId,
          role: "assistant",
          text: answer,
        });

        await finalizeMessage({
          itemId: assistantItemId,
          role: "assistant",
          text: answer,
          interrupted: false,
        });

        void logTimeline({
          kind: "response_generated",
          label: "Response generated",
          detail: answer.slice(0, 100),
        }).catch(() => {});

        /*
         * --------------------------------------------------------
         * Speak response
         * --------------------------------------------------------
         */

        speak(answer);
      } catch (err) {
        /*
         * Deactivation intentionally aborted the request.
         */
        if (
          err instanceof DOMException &&
          err.name === "AbortError"
        ) {
          return;
        }

        const message =
          err instanceof Error
            ? err.message
            : String(err);

        console.error(
          "[jarvis] Ollama/Friday error:",
          err
        );

        setError(message);
        setOrbState("error");

        window.setTimeout(() => {
          if (activeRef.current) {
            setOrbState("listening");
          }
        }, 1800);
      } finally {
        processingRef.current = false;
        abortControllerRef.current = null;
      }
    },
    [
      executeBrowserTool,
      finalizeMessage,
      logTimeline,
      speak,
      upsertStreaming,
    ]
  );

  /*
   * ------------------------------------------------------------
   * Activate Jarvis
   * ------------------------------------------------------------
   */

  const activate = useCallback(async () => {
    if (activeRef.current || connecting) {
      return;
    }

    setConnecting(true);
    setError(null);

    try {
      const SpeechRecognition =
        window.SpeechRecognition ??
        window.webkitSpeechRecognition;

      if (!SpeechRecognition) {
        throw new Error(
          "Speech recognition is not supported. Please use Google Chrome or Microsoft Edge."
        );
      }

      const recognition = new SpeechRecognition();

      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.lang = "en-US";

      /*
       * Recognition started
       */

      recognition.onstart = () => {
        if (!speakingRef.current) {
          setOrbState("listening");
        }
      };

      /*
       * Speech detected
       */

      recognition.onresult = (event) => {
        if (!activeRef.current) return;
        if (speakingRef.current) return;
        if (processingRef.current) return;

        const indexes = Object.keys(event.results);

        if (indexes.length === 0) {
          return;
        }

        const lastIndex =
          Number(indexes[indexes.length - 1]);

        const result = event.results[lastIndex];

        if (!result) {
          return;
        }

        const text =
          result[0]?.transcript?.trim();

        if (!text) {
          return;
        }

        console.log(
          "[jarvis] Heard:",
          text
        );

        void askOllama(text);
      };

      /*
       * Recognition error
       */

      recognition.onerror = (event) => {
        console.warn(
          "[jarvis] Speech recognition error:",
          {
            error: event?.error,
            message: event?.message,
          }
        );

        if (
          event?.error === "not-allowed" ||
          event?.error === "service-not-allowed"
        ) {
          activeRef.current = false;

          setActive(false);
          setOrbState("error");

          setError(
            "Microphone or speech recognition permission denied. Allow microphone access in Chrome."
          );

          try {
            recognition.stop();
          } catch {
            // Ignore.
          }
        }
      };

      /*
       * Recognition stopped
       */

      recognition.onend = () => {
        if (
          activeRef.current &&
          !speakingRef.current &&
          !processingRef.current
        ) {
          window.setTimeout(() => {
            if (!activeRef.current) return;
            if (speakingRef.current) return;
            if (processingRef.current) return;

            try {
              recognition.start();
            } catch {
              // Already running.
            }
          }, 250);
        }
      };

      recognitionRef.current = recognition;

      activeRef.current = true;

      setActive(true);
      setOrbState("listening");

      /*
       * Convex voice state
       */

      void setVoiceState({
        orbState: "listening",
        sessionActive: true,
      }).catch(() => {});

      /*
       * Timeline
       */

      void logTimeline({
        kind: "completed",
        label: "Jarvis online",
        detail: "Friday/Ollama voice session active",
      }).catch(() => {});

      /*
       * Start microphone
       */

      recognition.start();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : String(err);

      console.error(
        "[jarvis] Activation failed:",
        err
      );

      setError(message);
      setOrbState("error");

      activeRef.current = false;
      setActive(false);
    } finally {
      setConnecting(false);
    }
  }, [
    askOllama,
    connecting,
    logTimeline,
    setVoiceState,
  ]);

  /*
   * ------------------------------------------------------------
   * Deactivate Jarvis
   * ------------------------------------------------------------
   */

  const deactivate = useCallback(() => {
    activeRef.current = false;
    processingRef.current = false;

    /*
     * Cancel current API request.
     */

    abortControllerRef.current?.abort();
    abortControllerRef.current = null;

    /*
     * Stop microphone.
     */

    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore.
    }

    recognitionRef.current = null;

    /*
     * Stop speech.
     */

    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    speakingRef.current = false;

    setActive(false);
    setOrbState("idle");

    void setVoiceState({
      orbState: "idle",
      sessionActive: false,
    }).catch(() => {});
  }, [setVoiceState]);

  /*
   * ------------------------------------------------------------
   * System notification
   * ------------------------------------------------------------
   */

  const notifySystem = useCallback(
    (text: string) => {
      if (!activeRef.current) {
        return;
      }

      void askOllama(text);
    },
    [askOllama]
  );

  /*
   * ------------------------------------------------------------
   * Orb animation
   * ------------------------------------------------------------
   */

  const getLevel = useCallback(() => {
    if (speakingRef.current) {
      return 0.55 + Math.random() * 0.25;
    }

    if (activeRef.current) {
      return 0.15 + Math.random() * 0.15;
    }

    return 0;
  }, []);

  /*
   * ------------------------------------------------------------
   * Return
   * ------------------------------------------------------------
   */

  return {
    orbState,
    active,
    connecting,
    error,
    activate,
    deactivate,
    getLevel,
    notifySystem,
  };
}
