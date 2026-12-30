"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ActionResult } from "@/lib/actions/result";
import type { AnswerId, Answers } from "@/lib/trips/standard/answers";
import { applyAnswer } from "@/lib/trips/standard/edit";
import type { TripOptions } from "@/lib/trips/standard/lists";

// Saves the trip form while the agency works (spec 0031): a moment after the last change, one save at
// a time, always the newest answers. Another window's newer draft is never overwritten; the form says
// so and offers to load it.

const SAVE_AFTER_MS = 800;

export type SaveState =
  | { is: "saved" }
  | { is: "saving" }
  /** `code`: why the last try failed; null while the timer runs. */
  | { is: "unsaved"; code: string | null }
  | { is: "changed" };

/** Stores one draft; `version` is what this window saw last (null: nothing stored yet). */
export type SaveDraft<Version> = (
  answers: Answers,
  version: Version | null,
) => Promise<ActionResult<{ version: Version }>>;

export function useDraft<Version extends string | number>({
  saveDraft,
  initial,
  stored,
  storedVersion,
  options,
}: {
  saveDraft: SaveDraft<Version>;
  /** What the form opens with; may already hold a suggestion the server does not have. */
  initial: Answers;
  stored: Answers;
  storedVersion: Version | null;
  options: TripOptions;
}) {
  const [answers, setAnswers] = useState(initial);
  const [state, setState] = useState<SaveState>({ is: "saved" });
  const [version, setVersion] = useState(storedVersion);
  const latest = useRef(initial);
  const saved = useRef(stored);
  const current = useRef(storedVersion);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef<Promise<boolean> | null>(null);
  const store = useRef(saveDraft);
  useEffect(() => {
    store.current = saveDraft;
  }, [saveDraft]);

  /** Saves until the server has the newest answers. False when it could not. */
  const save = useCallback(async (): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (running.current) return running.current;
    const work = (async () => {
      while (saved.current !== latest.current || current.current === null) {
        const sending = latest.current;
        setState({ is: "saving" });
        let result;
        try {
          result = await store.current(sending, current.current);
        } catch {
          result = { ok: false as const, code: "unexpected" };
        }
        if (!result.ok) {
          setState(
            result.code === "draft_changed"
              ? { is: "changed" }
              : { is: "unsaved", code: result.code },
          );
          return false;
        }
        saved.current = sending;
        current.current = result.data.version;
        setVersion(result.data.version);
      }
      setState({ is: "saved" });
      return true;
    })();
    running.current = work;
    try {
      return await work;
    } finally {
      running.current = null;
    }
  }, []);

  const soon = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), SAVE_AFTER_MS);
  }, [save]);

  const set = useCallback(
    <Id extends AnswerId>(id: Id, value: Answers[Id]) => {
      latest.current = applyAnswer(latest.current, id, value, options);
      setAnswers(latest.current);
      // A newer draft exists: nothing typed here may overwrite it.
      setState((before) => (before.is === "changed" ? before : { is: "unsaved", code: null }));
      soon();
    },
    [options, soon],
  );

  useEffect(() => {
    if (saved.current !== latest.current) soon();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [soon]);

  // Closing the tab a moment after an answer would lose it.
  useEffect(() => {
    if (state.is === "saved") return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state.is]);

  return { answers, set, state, save, version, readVersion: () => current.current };
}
