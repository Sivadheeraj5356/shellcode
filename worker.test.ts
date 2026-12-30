import { test, expect } from "bun:test";
import worker, { scoreWorkerTask, validateProxyUrl, WORKER_MODELS } from "./worker";

test("scoreWorkerTask routes simple, standard, and complex tasks accurately", () => {
  expect(scoreWorkerTask("rename foo to bar").tier).toBe("light");
  expect(scoreWorkerTask("Why is test/auth.test.ts failing?").tier).toBe("standard");
  expect(scoreWorkerTask("Refactor the distributed cache and fix the concurrency race condition", 4).tier).toBe("heavy");
});

test("validateProxyUrl enforces HTTPS and allowlisted provider hosts only", () => {
  expect(validateProxyUrl("https://openrouter.ai/api/v1/chat/completions").hostname).toBe("openrouter.ai");
  expect(validateProxyUrl("https://api.anthropic.com/v1/messages").hostname).toBe("api.anthropic.com");
  for (const bad of [
    "http://openrouter.ai/api/v1/models",
    "https://169.254.169.254/latest/meta-data",
    "https://evil.example.com/v1/chat/completions",
    "https://user:pass@openrouter.ai/api/v1/models",
  ]) {
    expect(() => validateProxyUrl(bad)).toThrow();
  }
});

test("/api/status reports online availability and supported harnesses", async () => {
  const env = {
    AI: { run: async () => ({ response: "ok" }) },
    ASSETS: { fetch: async () => new Response("asset") },
  };
  const res = await worker.fetch(new Request("https://shellcode.example/api/status"), env);
  expect(res.status).toBe(200);
  const data = (await res.json()) as any;
  expect(data.online).toBe(true);
  expect(data.proxy).toBe(true);
  expect(data.harnesses).toContain("claude-code");
  expect(data.harnesses).toContain("codex");
  expect(data.harnesses).toContain("antigravity");
  expect(data.harnesses).toContain("opencode");
});

test("/api/chat routes by task complexity and falls back on primary model failure", async () => {
  const calls: string[] = [];
  const env = {
    AI: {
      run: async (model: string) => {
        calls.push(model);
        if (calls.length === 1) throw new Error("transient rate limit");
        return { response: "<<<FILE:src/a.ts>>>\nexport const x = 1\n<<<END_FILE>>>" };
      },
    },
    ASSETS: { fetch: async () => new Response("asset") },
  };
  const res = await worker.fetch(
    new Request("https://shellcode.example/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        harness: "antigravity",
        messages: [{ role: "user", content: "rename foo to bar" }],
        files: [{ path: "src/a.ts", content: "export const foo = 1" }],
      }),
    }),
    env
  );
  expect(res.status).toBe(200);
  const data = (await res.json()) as any;
  expect(data.tier).toBe("light");
  expect(data.harness).toBe("antigravity");
  expect(calls[0]).toBe(WORKER_MODELS.light[0]);
  expect(data.model).toBe(WORKER_MODELS.light[1]);
  expect(data.fallbacks).toEqual([WORKER_MODELS.light[0]]);
  expect(data.text).toContain("<<<FILE:src/a.ts>>>");
});

test("/api/proxy blocks non-allowlisted SSRF targets with 400", async () => {
  const env = { ASSETS: { fetch: async () => new Response("asset") } };
  const res = await worker.fetch(
    new Request("https://shellcode.example/api/proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: "http://127.0.0.1:8080/secret", method: "GET" }),
    }),
    env
  );
  expect(res.status).toBe(400);
});

test("/app/* asset responses carry strict CSP and frame protection headers", async () => {
  const env = { ASSETS: { fetch: async () => new Response("<html></html>") } };
  const res = await worker.fetch(new Request("https://shellcode.example/app/"), env);
  expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
  expect(res.headers.get("X-Frame-Options")).toBe("DENY");
  expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
});
