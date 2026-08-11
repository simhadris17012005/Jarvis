"use client";

import { useCallback, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { OrbState } from "@/lib/types";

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

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;

  start: () => void;
  stop: () => void;

  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: unknown) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  }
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

  const upsertStreaming = useMutation(api.messages.upsertStreaming);
  const finalizeMessage = useMutation(api.messages.finalize);
  const logTimeline = useMutation(api.timeline.log);
  const setVoiceState = useMutation(api.voiceState.set);

  /*
   * ------------------------------------------------------------
   * Text to Speech
   * ------------------------------------------------------------
   */

  const speak = useCallback(
    (text: string) => {
      if (!text.trim()) return;

      window.speechSynthesis.cancel();

      // Stop listening while Jarvis is speaking.
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore recognition stop race.
      }

      speakingRef.current = true;
      setOrbState("speaking");

      const utterance = new SpeechSynthesisUtterance(text);

      utterance.lang = "en-US";
      utterance.rate = 0.95;
      utterance.pitch = 0.9;
      utterance.volume = 1;

      utterance.onend = () => {
        speakingRef.current = false;

        if (activeRef.current) {
          setOrbState("listening");

          // Start listening again after Jarvis finishes.
          setTimeout(() => {
            if (!activeRef.current || speakingRef.current) return;

            try {
              recognitionRef.current?.start();
            } catch {
              // Already running.
            }
          }, 150);
        } else {
          setOrbState("idle");
        }
      };

      utterance.onerror = () => {
        speakingRef.current = false;

        if (activeRef.current) {
          setOrbState("listening");

          setTimeout(() => {
            if (!activeRef.current || speakingRef.current) return;

            try {
              recognitionRef.current?.start();
            } catch {
              // Already running.
            }
          }, 150);
        } else {
          setOrbState("idle");
        }
      };

      window.speechSynthesis.speak(utterance);
    },
    []
  );

  /*
   * ------------------------------------------------------------
   * Ollama Chat
   * ------------------------------------------------------------
   */

  const askOllama = useCallback(
    async (text: string) => {
      if (!text.trim()) return;

      // Prevent multiple Ollama requests at the same time.
      if (processingRef.current) return;

      processingRef.current = true;

      setError(null);
      setOrbState("thinking");

      const userItemId = `ollama-user-${Date.now()}`;
      const assistantItemId = `ollama-assistant-${Date.now()}`;

      try {
        /*
         * Save user message
         */
        await upsertStreaming({
          itemId: userItemId,
          role: "user",
          text,
        });

        await finalizeMessage({
          itemId: userItemId,
          role: "user",
          text,
          interrupted: false,
        });

        void logTimeline({
          kind: "user_spoke",
          label: "User spoke",
          detail: text.slice(0, 80),
        }).catch(() => { });

        /*
         * Ask Ollama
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
                content: text,
              },
            ],
          }),
        });

        if (!response.ok) {
          const errorText = await response.text().catch(() => "");

          throw new Error(
            `Ollama request failed (${response.status})${errorText
              ? `: ${errorText.slice(0, 500)}`
              : ""
            }`
          );
        }

        if (!response.body) {
          throw new Error(
            "Ollama response body is not readable"
          );
        }

        /*
         * Ollama stream is NDJSON:
         *
         * {"message":{"content":"Hello"}}
         * {"message":{"content":" there"}}
         * {"done":true}
         */

        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        let buffer = "";
        let answer = "";

        while (true) {
          const { done, value } = await reader.read();

          if (done) break;

          buffer += decoder.decode(value, {
            stream: true,
          });

          const lines = buffer.split("\n");

          // Keep incomplete line for next chunk.
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            const trimmed = line.trim();

            if (!trimmed) continue;

            try {
              const chunk = JSON.parse(trimmed);

              const token =
                chunk?.message?.content ?? "";

              if (!token) continue;

              answer += token;

              /*
               * Show response immediately in dashboard.
               */
              await upsertStreaming({
                itemId: assistantItemId,
                role: "assistant",
                text: answer,
              });
            } catch (parseError) {
              console.warn(
                "[jarvis] Ollama stream parse warning:",
                parseError
              );
            }
          }
        }

        /*
         * Decode remaining bytes.
         */
        buffer += decoder.decode();

        if (buffer.trim()) {
          const lines = buffer.split("\n");

          for (const line of lines) {
            const trimmed = line.trim();

            if (!trimmed) continue;

            try {
              const chunk = JSON.parse(trimmed);

              const token =
                chunk?.message?.content ?? "";

              if (token) {
                answer += token;

                await upsertStreaming({
                  itemId: assistantItemId,
                  role: "assistant",
                  text: answer,
                });
              }
            } catch {
              // Ignore incomplete final chunk.
            }
          }
        }

        if (!answer.trim()) {
          throw new Error(
            "Ollama returned an empty response"
          );
        }

        /*
         * Finalize assistant message.
         */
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
        }).catch(() => { });

        /*
         * Speak response.
         */
        speak(answer);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : String(err);

        console.error(
          "[jarvis] Ollama error:",
          err
        );

        setError(message);
        setOrbState("error");

        window.setTimeout(() => {
          if (activeRef.current) {
            setOrbState("listening");
          }
        }, 1500);
      } finally {
        processingRef.current = false;
      }
    },
    [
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
    if (activeRef.current || connecting) return;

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
       * Recognition started.
       */
      recognition.onstart = () => {
        if (!speakingRef.current) {
          setOrbState("listening");
        }
      };

      /*
       * Speech detected.
       */
      recognition.onresult = (event) => {
        if (speakingRef.current) return;
        if (processingRef.current) return;

        const indexes = Object.keys(event.results);

        const lastIndex =
          Number(indexes[indexes.length - 1]);

        const result =
          event.results[lastIndex];

        if (!result) return;

        const text =
          result[0]?.transcript?.trim();

        if (!text) return;

        void askOllama(text);
      };

      /*
       * Recognition error.
       */
      recognition.onerror = (event: any) => {
        console.warn("[jarvis] speech recognition error:", {
          error: event?.error,
          message: event?.message,
        });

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
            // Ignore
          }
        }
      };

      /*
       * Recognition stopped.
       *
       * Restart automatically when Jarvis is active
       * and is not speaking.
       */
      recognition.onend = () => {
        if (
          activeRef.current &&
          !speakingRef.current &&
          !processingRef.current
        ) {
          setTimeout(() => {
            if (
              !activeRef.current ||
              speakingRef.current ||
              processingRef.current
            ) {
              return;
            }

            try {
              recognition.start();
            } catch {
              // Ignore already-started race.
            }
          }, 200);
        }
      };

      recognitionRef.current = recognition;

      activeRef.current = true;

      setActive(true);
      setOrbState("listening");

      /*
       * Convex shared voice state.
       */
      void setVoiceState({
        orbState: "listening",
        sessionActive: true,
      }).catch(() => { });

      /*
       * Timeline.
       */
      void logTimeline({
        kind: "completed",
        label: "Jarvis online",
        detail:
          "Ollama/Gemma3 voice session active",
      }).catch(() => { });

      /*
       * Start microphone recognition.
       */
      recognition.start();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : String(err);

      console.error(
        "[jarvis] Ollama activation failed:",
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

    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore recognition stop error.
    }

    recognitionRef.current = null;

    window.speechSynthesis.cancel();

    speakingRef.current = false;

    setActive(false);
    setOrbState("idle");

    void setVoiceState({
      orbState: "idle",
      sessionActive: false,
    }).catch(() => { });
  }, [setVoiceState]);

  /*
   * ------------------------------------------------------------
   * System notification
   * ------------------------------------------------------------
   */

  const notifySystem = useCallback(
    (text: string) => {
      if (!activeRef.current) return;

      void askOllama(text);
    },
    [askOllama]
  );

  /*
   * ------------------------------------------------------------
   * Orb animation level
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