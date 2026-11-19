import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseStoredPicks, togglePick } from "@/lib/compare/picks";

// Spec 0008 AC-2, AC-8: the picks' rules and the shared store, in node with a stubbed window.

const track = vi.fn();
vi.mock("@/lib/observability/analytics", () => ({ track: (...args: unknown[]) => track(...args) }));

const a = { slug: "reef", title: "Reef day" };
const b = { slug: "siwa", title: "Siwa" };
const c = { slug: "desert", title: "Desert" };
const d = { slug: "canyon", title: "Canyon" };

describe("picks (AC-2)", () => {
  it("accepts only a valid stored list", () => {
    expect(parseStoredPicks(JSON.stringify([a, b]))).toEqual([a, b]);
    expect(parseStoredPicks(null)).toEqual([]);
    expect(parseStoredPicks("not json")).toEqual([]);
    expect(parseStoredPicks(JSON.stringify([a, a]))).toEqual([]);
    expect(parseStoredPicks(JSON.stringify([a, b, c, d]))).toEqual([]);
    expect(parseStoredPicks(JSON.stringify([{ slug: "Bad Slug", title: "x" }]))).toEqual([]);
    expect(parseStoredPicks(JSON.stringify([{ slug: "ok", title: "x".repeat(121) }]))).toEqual([]);
  });

  it("adds, removes a picked trip, and replaces the oldest at the cap", () => {
    expect(togglePick([a], b)).toEqual({ picks: [a, b], replaced: null, added: true });
    expect(togglePick([a, b], a)).toEqual({ picks: [b], replaced: null, added: false });
    expect(togglePick([a, b, c], d)).toEqual({
      picks: [b, c, d],
      replaced: { old: a, added: d },
      added: true,
    });
  });
});

type Listener = (event: { key: string | null }) => void;

function stubWindow(storage: Map<string, string> | "blocked") {
  const listeners = new Set<Listener>();
  const localStorage = {
    getItem: (key: string) => {
      if (storage === "blocked") throw new Error("SecurityError");
      return storage.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (storage === "blocked") throw new Error("SecurityError");
      storage.set(key, value);
    },
  };
  vi.stubGlobal("window", {
    localStorage,
    addEventListener: (_type: string, listener: Listener) => listeners.add(listener),
    removeEventListener: (_type: string, listener: Listener) => listeners.delete(listener),
  });
  return { fire: (key: string | null) => listeners.forEach((listener) => listener({ key })) };
}

describe("the compare store (AC-2, AC-8)", () => {
  beforeEach(async () => {
    track.mockClear();
    vi.unstubAllGlobals();
    (await import("./compare-store")).resetCompareStoreForTests();
  });

  it("persists picks, notices a replacement, and sends compare_started only on the first pick", async () => {
    const storage = new Map<string, string>();
    stubWindow(storage);
    const store = await import("./compare-store");
    store.toggleCompare(a, { tripId: "t-a", source: "card" });
    expect(track).toHaveBeenCalledWith("compare_started", { trip_id: "t-a", source: "card" });
    store.toggleCompare(b, { tripId: "t-b", source: "card" });
    store.toggleCompare(c, { tripId: "t-c", source: "trip_page" });
    vi.useFakeTimers();
    store.toggleCompare(d, { tripId: "t-d", source: "trip_page" });
    expect(store.getCompareSnapshot().notice).toMatchObject({ old: "Reef day", added: "Canyon" });
    vi.advanceTimersByTime(6000);
    expect(store.getCompareSnapshot().notice).toBeNull();
    vi.useRealTimers();
    expect(track).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.get("leal_compare")!)).toEqual([b, c, d]);
    store.removeCompare(["desert"]);
    expect(JSON.parse(storage.get("leal_compare")!)).toEqual([b, d]);
    store.clearCompare();
    expect(JSON.parse(storage.get("leal_compare")!)).toEqual([]);
  });

  it("follows another tab without counting it as this tab's action", async () => {
    const storage = new Map<string, string>();
    const window = stubWindow(storage);
    const store = await import("./compare-store");
    const changes = vi.fn();
    const unsubscribe = store.subscribeCompare(changes);
    store.toggleCompare(a, { tripId: "t-a", source: "card" });
    track.mockClear();
    storage.set("leal_compare", JSON.stringify([]));
    window.fire("leal_compare");
    storage.set("leal_compare", JSON.stringify([b]));
    window.fire("leal_compare");
    window.fire("some_other_key");
    expect(store.getCompareSnapshot().picks).toEqual([b]);
    expect(changes).toHaveBeenCalledTimes(3);
    expect(track).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("keeps working in memory when storage is blocked", async () => {
    stubWindow("blocked");
    const store = await import("./compare-store");
    expect(() => store.toggleCompare(a, { tripId: "t-a", source: "card" })).not.toThrow();
    store.toggleCompare(b, { tripId: "t-b", source: "card" });
    expect(store.getCompareSnapshot().picks).toEqual([a, b]);
    expect(() => store.removeCompare(["reef"])).not.toThrow();
    expect(store.getCompareSnapshot().picks).toEqual([b]);
  });

  it("never writes back a stale list when another tab changed the picks unheard (security review 09)", async () => {
    const storage = new Map<string, string>();
    stubWindow(storage);
    const store = await import("./compare-store");
    store.toggleCompare(a, { tripId: "t-a", source: "card" });
    // Another tab adds two trips while nothing here listens to the storage event.
    storage.set("leal_compare", JSON.stringify([a, b, c]));
    store.removeCompare(["reef"]);
    expect(JSON.parse(storage.get("leal_compare")!)).toEqual([b, c]);
  });
});
