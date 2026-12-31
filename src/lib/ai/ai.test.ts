import { describe, expect, it, vi } from "vitest";
import { askFake } from "./fake";
import { aiReady, resolveAiSettings } from "./index";
import type { AiRequest } from "./types";
import { askWorkersAi, readJson } from "./workers-ai";

// The AI door (spec 0038). No test calls the real model: `doFetch` stands in for the network.

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const config = { accountId: ACCOUNT, token: "made-up" };
const request: AiRequest = {
  name: "answers",
  system: "rules",
  user: "the agency's words",
  schema: { type: "object" },
  maxTokens: 100,
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const answer = (content: unknown) =>
  reply({
    result: {
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 1000, completion_tokens: 1000 },
    },
  });
const refused = (code: number, status = 429) => reply({ errors: [{ code }] }, status);

describe("resolveAiSettings", () => {
  const production = { NODE_ENV: "production", VERCEL_ENV: "production" };
  const keys = { ["WORKERS_AI_ACCOUNT_ID"]: ACCOUNT, ["WORKERS_AI_TOKEN"]: "made-up" };
  it("uses Cloudflare on a deployment that has its settings", () => {
    expect(resolveAiSettings({ ...production, ...keys })).toMatchObject({ mode: "cloudflare" });
  });
  it("is off without them, and never falls back to the fake on a deployment", () => {
    expect(aiReady(production)).toBe(false);
    expect(aiReady({ ...production, AI_PROVIDER: "fake" })).toBe(false);
    expect(aiReady({ ...production, ...keys, AI_PROVIDER: "other" })).toBe(false);
  });
  it("refuses an account id that is not one: it goes into the address", () => {
    const env = { ...production, ...keys, ["WORKERS_AI_ACCOUNT_ID"]: "../../zones" };
    expect(aiReady(env)).toBe(false);
  });
  it("uses the fake locally, unless asked for the real one", () => {
    expect(resolveAiSettings({ NODE_ENV: "development" })).toEqual({ mode: "fake" });
    expect(resolveAiSettings({ NODE_ENV: "development", AI_PROVIDER: "cloudflare" })).toEqual({
      mode: "off",
    });
  });
});

describe("askWorkersAi", () => {
  it("sends the schema and reads the reply and its cost", async () => {
    const doFetch = vi.fn(async (...call: [unknown, RequestInit?]) => {
      expect(call).toHaveLength(2);
      return answer('{"price":{"v":5}}');
    });
    const result = await askWorkersAi(config, request, { doFetch: doFetch as typeof fetch });
    expect(result).toEqual({ ok: true, value: { price: { v: 5 } }, neurons: 100 });
    const [url, init] = doFetch.mock.calls[0]!;
    expect(url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/@cf/openai/gpt-oss-120b`,
    );
    const body = JSON.parse(String(init?.body));
    expect(body.response_format.json_schema.schema).toEqual({ type: "object" });
    expect(body.temperature).toBe(0);
  });

  it("stops at once when the free amount is used up", async () => {
    const doFetch = vi.fn(async () => refused(3036));
    const result = await askWorkersAi(config, request, { doFetch });
    expect(result).toEqual({ ok: false, reason: "used_up" });
    expect(doFetch).toHaveBeenCalledTimes(1);
  });

  it("tries once more after a bad reply, and not a third time", async () => {
    const good = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(answer("no json here"))
      .mockResolvedValueOnce(answer("{}"));
    expect(await askWorkersAi(config, request, { doFetch: good })).toMatchObject({ ok: true });
    const busy = vi.fn(async () => refused(3040));
    expect(await askWorkersAi(config, request, { doFetch: busy })).toEqual({
      ok: false,
      reason: "busy",
    });
    expect(busy).toHaveBeenCalledTimes(2);
  });

  it("does not try again after a refused key or a slow reply", async () => {
    const wrongKey = vi.fn(async () => refused(10000, 401));
    expect(await askWorkersAi(config, request, { doFetch: wrongKey })).toMatchObject({ ok: false });
    expect(wrongKey).toHaveBeenCalledTimes(1);
    const slow = vi.fn(async () => {
      throw new DOMException("slow", "TimeoutError");
    });
    expect(await askWorkersAi(config, request, { doFetch: slow })).toMatchObject({ ok: false });
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it("reports a problem without a word of the text, the reply, or the key", async () => {
    const problems: string[] = [];
    const doFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(answer("the model's words"))
      .mockResolvedValueOnce(reply({ errors: [{ code: 1, message: "made-up said" }] }, 500));
    await askWorkersAi(config, request, { doFetch, onProblem: (detail) => problems.push(detail) });
    expect(problems).toEqual(["the reply was not JSON", "status 500, error 1"]);
  });
});

describe("readJson", () => {
  it.each([
    ['```json\n{"a":1}\n```', { a: 1 }],
    [{ a: 1 }, { a: 1 }],
    ["[1]", null],
    ['{"a":', null],
    [null, null],
  ])("%j", (content, value) => {
    expect(readJson(content)).toEqual(value);
  });
});

describe("the fake", () => {
  it("answers only from sentences it knows, the same way every time", async () => {
    const text = "Up to 12 travelers. We leave Dahab at 8:00 AM";
    const first = await askFake({ ...request, user: text });
    expect(first).toEqual(await askFake({ ...request, user: text }));
    expect(first).toMatchObject({
      ok: true,
      value: { groupMax: { v: 12 }, start: { v: "08:00" } },
    });
    expect(await askFake({ ...request, user: "hello" })).toMatchObject({ value: {} });
  });
});
