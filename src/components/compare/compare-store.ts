"use client";

import { useSyncExternalStore } from "react";
import {
  COMPARE_STORAGE_KEY,
  type Pick,
  parseStoredPicks,
  togglePick,
  withoutSlugs,
} from "@/lib/compare/picks";
import { track } from "@/lib/observability/analytics";

// The one comparison store for the tab (spec 0008 AC-2, AC-8): every toggle and bar reads it through
// `useSyncExternalStore` (a cached snapshot; the server snapshot is always empty, so hydration never
// mismatches). Kept in localStorage; other tabs follow through the `storage` event. With storage
// unavailable the picks live in memory for this page and nothing errors.

export type ReplacedNotice = { old: string; added: string; at: number };

type State = { picks: Pick[]; notice: ReplacedNotice | null };

const EMPTY: State = { picks: [], notice: null };
const NOTICE_MS = 6000;

let state: State | null = null;
const listeners = new Set<() => void>();
let noticeTimer: ReturnType<typeof setTimeout> | null = null;

/** The stored picks, or null when storage cannot be read (then memory is the truth). */
function readStorage(): Pick[] | null {
  try {
    return parseStoredPicks(window.localStorage.getItem(COMPARE_STORAGE_KEY));
  } catch {
    return null;
  }
}

function writeStorage(picks: Pick[]) {
  try {
    window.localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(picks));
  } catch {
    // Storage blocked or full: the picks stay in memory for this page.
  }
}

function current(): State {
  state ??= { picks: readStorage() ?? [], notice: null };
  return state;
}

/**
 * The state with the picks read again from storage: another tab may have changed them while nothing
 * here listened (security review 09), so a change never writes back a stale list.
 */
function fresh(): State {
  const stored = readStorage();
  const base = current();
  if (stored === null) return base;
  state = { ...base, picks: stored };
  return state;
}

function emit() {
  for (const listener of listeners) listener();
}

function set(next: State, persist: boolean) {
  state = next;
  if (persist) writeStorage(next.picks);
  emit();
}

function onStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== COMPARE_STORAGE_KEY) return;
  // Another tab changed the picks: follow them, never counting it as this tab's action (AC-8).
  set(fresh(), false);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener("storage", onStorage);
    // Changes made in another tab while nothing listened here.
    const before = current().picks;
    if (JSON.stringify(fresh().picks) !== JSON.stringify(before)) queueMicrotask(emit);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

const getServerSnapshot = () => EMPTY;

/** The store's current state and subscription, for code outside React (and tests). */
export { current as getCompareSnapshot, subscribe as subscribeCompare };

/** The picks and the current "replaced" notice, shared by every component in the tab. */
export function useCompareState(): State {
  return useSyncExternalStore(subscribe, current, getServerSnapshot);
}

/** A toggle press by the tourist in this tab (AC-2); `compare_started` on the first pick (AC-8). */
export function toggleCompare(
  pick: Pick,
  event: { tripId: string; source: "card" | "trip_page" },
): void {
  const before = fresh();
  const result = togglePick(before.picks, pick);
  let notice = before.notice;
  if (result.replaced) {
    notice = { old: result.replaced.old.title, added: result.replaced.added.title, at: Date.now() };
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      if (state?.notice?.at === notice?.at) set({ ...current(), notice: null }, false);
    }, NOTICE_MS);
  }
  set({ picks: result.picks, notice }, true);
  if (before.picks.length === 0 && result.picks.length === 1) {
    track("compare_started", { trip_id: event.tripId, source: event.source });
  }
}

/** Removes trips by slug (the Remove link, a dropped trip on /compare). */
export function removeCompare(slugs: readonly string[]): void {
  const before = fresh();
  const picks = withoutSlugs(before.picks, slugs);
  if (picks.length !== before.picks.length) set({ ...before, picks }, true);
}

export function clearCompare(): void {
  set({ picks: [], notice: null }, true);
}

/** Test hook: forget the cached state (storage is read again on next use). */
export function resetCompareStoreForTests(): void {
  state = null;
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = null;
}
