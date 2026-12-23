"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  countScene,
  describeHttpFailure,
  describeThrownFailure,
  type ConvertFailure,
} from "@/lib/convert-client";
import type { LocalInput } from "@/lib/local-engine";
import { UnreadableInputError } from "@/lib/local-engine/types";
import { buildSampleSkeleton } from "@/lib/sample-diagram";
import type { SceneElement } from "@/lib/session-store";
import type { Engine } from "./useSession";

const CLIENT_TIMEOUT_MS = 130_000; // slightly longer than the server's 120s

export type Outcome =
  | { kind: "plotted"; summary: string; seconds: number | null }
  | { kind: "fault"; failure: ConvertFailure; seconds: number | null };

interface Drawing {
  readonly elements: SceneElement[];
  readonly summary: string;
}

async function drawWithClaude(input: LocalInput, signal: AbortSignal): Promise<Drawing | ConvertFailure> {
  const formData = new FormData();
  formData.set("type", input.type);
  if (input.type === "text") formData.set("text", input.text);
  else formData.set("file", input.file, input.file.name);

  const response = await fetch("/api/convert", { method: "POST", body: formData, signal });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    return describeHttpFailure(response.status, body?.error);
  }
  const data = (await response.json()) as { elements: SceneElement[]; summary?: string };
  const { shapes, arrows } = countScene(data.elements);
  return { elements: data.elements, summary: data.summary ?? `Plotted ${shapes} shapes and ${arrows} connections.` };
}

function describeLocalFailure(error: unknown): ConvertFailure {
  if (error instanceof UnreadableInputError) return { kind: "input", message: error.message };
  return {
    kind: "server",
    message: "This couldn't be drawn. Check your connection, reload the page and try again. Your input is kept.",
  };
}

/** Runs one conversion at a time with either engine and reports how it went. */
export function useConversion(onDrawn: (elements: SceneElement[]) => void) {
  const [isConverting, setIsConverting] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const running = useRef<AbortController | null>(null);
  const cancelledByUser = useRef(false);

  useEffect(() => () => running.current?.abort(), []);

  useEffect(() => {
    if (!isConverting) return;
    const start = Date.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [isConverting]);

  const convert = useCallback(
    async (input: LocalInput, engine: Engine) => {
      if (running.current) return;
      const controller = new AbortController();
      running.current = controller;
      cancelledByUser.current = false;
      const timeout = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);
      const started = Date.now();
      const fail = (failure: ConvertFailure) =>
        setOutcome({ kind: "fault", failure, seconds: Math.round((Date.now() - started) / 1000) });

      setOutcome(null);
      setIsConverting(true);
      try {
        const result =
          engine === "claude"
            ? await drawWithClaude(input, controller.signal)
            : await (await import("@/lib/local-engine")).drawOnDevice(input);
        // Drawing on the device cannot be interrupted, so a late result is dropped instead.
        controller.signal.throwIfAborted();
        if ("kind" in result) return fail(result);
        onDrawn(result.elements);
        setOutcome({ kind: "plotted", summary: result.summary, seconds: Math.round((Date.now() - started) / 1000) });
      } catch (error: unknown) {
        const aborted = controller.signal.aborted;
        fail(engine === "claude" || aborted ? describeThrownFailure(error, cancelledByUser.current) : describeLocalFailure(error));
      } finally {
        clearTimeout(timeout);
        running.current = null;
        setIsConverting(false);
      }
    },
    [onDrawn],
  );

  const cancel = useCallback(() => {
    cancelledByUser.current = true;
    running.current?.abort();
  }, []);

  const loadSample = useCallback(async () => {
    if (running.current) return;
    try {
      const { buildElements } = await import("@/lib/local-engine");
      const elements = await buildElements(buildSampleSkeleton());
      const { shapes, arrows } = countScene(elements);
      onDrawn(elements);
      setOutcome({
        kind: "plotted",
        summary: `Sample loaded: ${shapes} shapes and ${arrows} connections. Edit it freely.`,
        seconds: null,
      });
    } catch {
      setOutcome({
        kind: "fault",
        failure: { kind: "server", message: "The sample diagram couldn't be loaded. Reload the page and try again." },
        seconds: null,
      });
    }
  }, [onDrawn]);

  return { isConverting, elapsed, outcome, clearOutcome: useCallback(() => setOutcome(null), []), convert, cancel, loadSample };
}
