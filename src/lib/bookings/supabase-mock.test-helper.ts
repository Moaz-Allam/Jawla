import { vi } from "vitest";

// A small stand in for the secret key client in unit tests: `rpc` answers per function name, and each
// `from(table)` read takes the next queued answer for that table (in call order). Never a database.

type Answer = { data: unknown; error: { code: string; message: string; details?: string } | null };

export function createSupabaseMock() {
  const rpcAnswers = new Map<string, Answer | ((args: Record<string, unknown>) => Answer)>();
  const tables = new Map<string, unknown[]>();
  const selects: { table: string; columns: string }[] = [];

  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    const answer = rpcAnswers.get(name);
    if (typeof answer === "function") return answer(args);
    return answer ?? { data: null, error: null };
  });

  const from = vi.fn((table: string) => {
    const next = () => {
      const queue = tables.get(table) ?? [];
      return queue.length > 0 ? queue.shift() : null;
    };
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "eq", "in", "not", "lt", "gte", "is", "or", "order", "limit"]) {
      builder[method] = () => builder;
    }
    // Remember what each read selects, so tests can prove a loader never asks for a column.
    builder.select = (columns: string) => {
      selects.push({ table, columns });
      return builder;
    };
    builder.maybeSingle = async () => ({ data: next() ?? null, error: null });
    builder.then = (resolve: (value: unknown) => unknown) =>
      resolve({ data: next() ?? [], error: null });
    return builder;
  });

  const client = { schema: () => ({ rpc }), from };

  return {
    client,
    rpc,
    from,
    selects,
    answerRpc(name: string, answer: Answer | ((args: Record<string, unknown>) => Answer)) {
      rpcAnswers.set(name, answer);
    },
    queue(table: string, ...rows: unknown[]) {
      tables.set(table, [...(tables.get(table) ?? []), ...rows]);
    },
    reset() {
      rpcAnswers.clear();
      tables.clear();
      selects.length = 0;
      rpc.mockClear();
      from.mockClear();
    },
    calls(name: string) {
      return rpc.mock.calls.filter(([called]) => called === name).map(([, args]) => args);
    },
  };
}
