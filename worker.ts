export interface Env {
  AI?: {
    run(model: string, input: Record<string, unknown>): Promise<unknown>;
  };
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  QUOTA?: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(url:string): Promise<Response> };
  };
}

export type Tier = "light" | "standard" | "heavy";

export const WORKER_MODELS: Record<Tier, string[]> = {
  light: [
    "@cf/meta/llama-3.1-8b-instruct-fast",
    "@cf/qwen/qwen2.5-coder-32b-instruct",
  ],
  standard: [
    "@cf/qwen/qwen2.5-coder-32b-instruct",
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "@cf/meta/llama-3.1-8b-instruct-fast",
  ],
  heavy: [
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "@cf/qwen/qwen2.5-coder-32b-instruct",
  ],
};

export const HARNESS_PROMPTS: Record<string, string> = {
  shellcode:
    "You are Shellcode, a concise, accurate coding agent operating inside an in-browser project workspace. Read the provided workspace files carefully before proposing changes. Be direct and technical.",
  "claude-code":
    "You are operating in Claude Code harness mode inside Shellcode. Think carefully before editing: briefly state your plan, make minimal surgical file edits, preserve existing style, and summarize verification steps.",
  codex:
    "You are operating in Codex harness mode inside Shellcode. Be autonomous, terse, and patch-first: inspect the files, emit clean complete edits immediately, and list exact checks to verify.",
  antigravity:
    "You are operating in Antigravity harness mode inside Shellcode. Structure your work cleanly: state key assumptions, break multi-file edits into verified steps, emit complete file updates, and verify edge cases.",
  opencode:
    "You are operating in OpenCode harness mode inside Shellcode. Focus on fast, multi-file, zero-fluff engineering output with clean diffs and concise explanations.",
  cursor:
    "You are operating in Cursor harness mode inside Shellcode. Deliver clean, idiomatic edits tailored to the active project files with crisp inline explanations.",
  "gemini-cli":
    "You are operating in Gemini CLI harness mode inside Shellcode. Analyze full repository context carefully and return well-structured, directly usable code updates.",
  aider:
    "You are operating in Aider harness mode inside Shellcode. Produce minimal, reviewable file changes with a suggested git commit message at the end.",
  goose:
    "You are operating in Goose harness mode inside Shellcode. Work step-by-step through the task and output clean, verified file updates.",
};

const FILE_EDIT_PROTOCOL = `
When you create or modify files in the user's browser workspace, emit each updated file using this exact block format so the workspace can show a diff and apply it with one click:

<<<FILE:path/to/file.ext>>>
complete updated file content here
<<<END_FILE>>>

Only emit <<<FILE:...>>> blocks when creating or changing workspace files. For pure questions or explanations, reply in normal Markdown.`;

const HEAVY_WORDS =
  /\b(refactor|architect\w*|redesign|migrat\w+|race condition|deadlock|concurren\w+|security|vulnerab\w+|performance|optimi[sz]e|rewrite|implement (a|an|the)? ?\w+ (system|service|engine|pipeline)|debug|root cause|across (the )?(repo|codebase|files)|multi[- ]file|from scratch|algorithm|schema|end[- ]to[- ]end|audit|whole (project|codebase|app)|entire (project|codebase|app)|distributed|offline|sync\w*|benchmark\w*|query planner|sliding window|idempoten\w+|monolith)\b/i;
const LIGHT_WORDS =
  /\b(typo|rename|format|lint|comment|docstring|explain|what is|what does|summari[sz]e|one[- ]liner|add a log|bump|version|readme|translate|list)\b/i;
const MEDIUM_WORDS =
  /\b(fail\w*|error|bug|broken|why|tests?|crash\w*|exception|regression|investigate|diagnose)\b/i;

export function scoreWorkerTask(prompt: string, fileCount = 0): { score: number; tier: Tier; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const p = prompt.trim();
  const words = p ? p.split(/\s+/).length : 0;
  if (words > 120) { score += 2; reasons.push(`long request (${words} words)`); }
  else if (words > 40) { score += 1; reasons.push(`medium request (${words} words)`); }

  const heavy = p.match(new RegExp(HEAVY_WORDS.source, "gi"));
  if (heavy) {
    score += Math.min(3, heavy.length * 2);
    reasons.push(`complex work: ${[...new Set(heavy.map((s) => s.toLowerCase()))].join(", ")}`);
  }
  const light = p.match(new RegExp(LIGHT_WORDS.source, "gi"));
  if (words < 8 && !heavy && !MEDIUM_WORDS.test(p)) { score -= 1; reasons.push("short request"); }
  else if (light && words < 12) { score -= 1; reasons.push("short request"); }
  if (light) {
    score -= Math.min(2, light.length);
    reasons.push(`simple work: ${[...new Set(light.map((s) => s.toLowerCase()))].join(", ")}`);
  }
  if (MEDIUM_WORDS.test(p)) { score += 1; reasons.push("diagnosis or testing work"); }
  if (/```|stack trace|traceback|\bat \S+:\d+/.test(p)) { score += 1; reasons.push("contains code or a stack trace"); }
  if (fileCount >= 4) { score += 2; reasons.push(`${fileCount} workspace files`); }
  else if (fileCount >= 2) { score += 1; reasons.push(`${fileCount} workspace files`); }

  const tier: Tier = score >= 2 ? "heavy" : score <= -1 ? "light" : "standard";
  if (reasons.length === 0) reasons.push("default tier");
  return { score, tier, reasons };
}

export const PROXY_ALLOWLIST = new Set([
  "openrouter.ai",
  "generativelanguage.googleapis.com",
  "api.groq.com",
  "api.cerebras.ai",
  "api.mistral.ai",
  "router.huggingface.co",
  "models.github.ai",
  "api.fireworks.ai",
  "api.openai.com",
  "api.anthropic.com",
]);

export function validateProxyUrl(raw: string): URL {
  const u = new URL(raw);
  if (u.protocol !== "https:") throw new Error("Proxy only allows HTTPS provider endpoints.");
  if (u.username || u.password) throw new Error("Credentials in URL are not allowed.");
  if (!PROXY_ALLOWLIST.has(u.hostname)) {
    throw new Error(`Host "${u.hostname}" is not on the Shellcode proxy allowlist.`);
  }
  const paths: Record<string,string> = {
    "openrouter.ai": "/api/v1", "generativelanguage.googleapis.com": "/v1beta/openai",
    "api.groq.com": "/openai/v1", "api.cerebras.ai": "/v1", "api.mistral.ai": "/v1",
    "router.huggingface.co": "/v1", "models.github.ai": "/inference",
    "api.fireworks.ai": "/inference/v1", "api.openai.com": "/v1", "api.anthropic.com": "/v1"
  };
  const base = paths[u.hostname];
  const chat = u.hostname === "api.anthropic.com" ? "/messages" : "/chat/completions";
  if (u.port || u.search || u.hash || ![base + "/models", base + chat].includes(u.pathname))
    throw Error("Only model discovery and chat endpoints are supported.");
  return u;
}

const SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};

const APP_CSP =
  "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; connect-src 'self' https: http://localhost:* http://127.0.0.1:*; worker-src 'self' blob:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'";

const ipHits = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(ip: string, limit = 30, windowMs = 60_000): boolean {
  const now = Date.now();
  const entry = ipHits.get(ip);
  if (!entry || now > entry.resetAt) {
    ipHits.set(ip, { count: 1, resetAt: now + windowMs });
    if (ipHits.size > 2000) {
      for (const [k, v] of ipHits) if (now > v.resetAt) ipHits.delete(k);
    }
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count++;
  return true;
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: SECURITY_HEADERS });
}

function extractAiText(result: unknown): string {
  if (!result || typeof result !== "object") return "";
  const r = result as Record<string, unknown>;
  if (typeof r.response === "string") return r.response.trim();
  const choices = r.choices as Array<{ message?: { content?: string } }> | undefined;
  if (choices?.[0]?.message?.content) return choices[0].message.content.trim();
  return "";
}

async function handleChat(req: Request, env: Env): Promise<Response> {
  if (!env.AI) {
    return json({ error: "Cloudflare Workers AI binding is not configured on this host." }, 503);
  }
  const ip = req.headers.get("cf-connecting-ip") || "local";
  if (!checkRateLimit(ip, 30, 60_000)) {
    return json({ error: "Rate limit reached (30 requests/min). Wait a moment or switch to your own API key." }, 429);
  }

  const body = (await req.json().catch(() => null)) as {
    messages?: Array<{ role: string; content: string }>;
    harness?: string;
    model?: string;
    files?: Array<{ path: string; content: string }>;
  } | null;

  if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
    return json({ error: "Provide at least one message." }, 400);
  }

  const cleanMessages = body.messages
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-16)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 14_000) }));

  if (cleanMessages.length === 0) {
    return json({ error: "Message content cannot be empty." }, 400);
  }

  const lastUser = [...cleanMessages].reverse().find((m) => m.role === "user")?.content || "";
  const files = Array.isArray(body.files) ? body.files.slice(0, 12) : [];
  const decision = scoreWorkerTask(lastUser, files.length);

  const harnessId = typeof body.harness === "string" && Object.hasOwn(HARNESS_PROMPTS, body.harness) ? body.harness : "shellcode";
  let systemContent = HARNESS_PROMPTS[harnessId] + "\n" + FILE_EDIT_PROTOCOL;
  if (files.length > 0) {
    let budget = 18_000;
    const chunks: string[] = ["\nCurrent workspace files:"];
    for (const f of files) {
      if (typeof f?.path !== "string" || typeof f?.content !== "string") continue;
      const snippet = f.content.slice(0, Math.min(4000, budget));
      budget -= snippet.length;
      chunks.push(`\n--- ${f.path} ---\n${snippet}`);
      if (budget <= 0) break;
    }
    systemContent += chunks.join("\n");
  }

  const requestedModel = typeof body.model === "string" && Object.values(WORKER_MODELS).flat().includes(body.model) ? body.model : null;
  const chain = requestedModel
    ? [requestedModel, ...WORKER_MODELS[decision.tier].filter((m) => m !== requestedModel)]
    : WORKER_MODELS[decision.tier];

  const payloadMessages = [{ role: "system", content: systemContent }, ...cleanMessages];
  const started = Date.now();
  const tried: string[] = [];

  for (const model of chain) {
    if (env.QUOTA) {
      const bytes = new TextEncoder().encode(JSON.stringify(payloadMessages)).length;
      // Reserve even a failed inference before calling the provider. Include prompt template overhead.
      const units = Math.ceil((bytes + 1536) * 0.061 + 1024 * 0.21);
      const ledger = env.QUOTA.get(env.QUOTA.idFromName("cloud"));
      const allowed = await ledger.fetch("https://internal/reserve?units=" + units);
      if (!allowed.ok) return json({ error: "Cloud allowance reached. Use offline Qwen, a local CLI or your own provider." }, 429);
    }
    tried.push(model);
    try {
      const res = await env.AI.run(model, {
        messages: payloadMessages,
        max_tokens: 1024,
        temperature: 0.2,
      });
      const text = extractAiText(res);
      if (text) {
        return json({
          text,
          model,
          tier: decision.tier,
          score: decision.score,
          reasons: decision.reasons,
          harness: harnessId,
          fallbacks: tried.slice(0, -1),
          latencyMs: Date.now() - started,
        });
      }
    } catch {
      // try next model in fallback chain
    }
  }

  return json(
    { error: "Free cloud models are temporarily busy. Retry in a few seconds or select an API key / local model." },
    502
  );
}

async function handleProxy(req: Request): Promise<Response> {
  const ip = req.headers.get("cf-connecting-ip") || "local";
  if (!checkRateLimit("proxy:" + ip, 40, 60_000)) {
    return json({ error: "Proxy rate limit reached. Try again shortly." }, 429);
  }

  const body = (await req.json().catch(() => null)) as {
    url?: string;
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } | null;

  if (!body || typeof body.url !== "string") {
    return json({ error: "Missing target provider URL." }, 400);
  }

  let target: URL;
  try {
    target = validateProxyUrl(body.url);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Invalid provider URL." }, 400);
  }

  const method = body.method === "GET" ? "GET" : "POST";
  if ((method === "GET") !== target.pathname.endsWith("/models"))
    return json({error:"Method does not match the selected endpoint."},400);
  const safeHeaders: Record<string, string> = { Accept: "application/json" };
  if (body.headers && typeof body.headers === "object") {
    for (const [k, v] of Object.entries(body.headers)) {
      if (
        typeof v === "string" &&
        /^(authorization|content-type|x-api-key|anthropic-version|http-referer|x-title)$/i.test(k)
      ) {
        safeHeaders[k] = v;
      }
    }
  }

  try {
    const upstream = await fetch(target.toString(), {
      method,
      headers: safeHeaders,
      body: method === "POST" && body.body !== undefined ? JSON.stringify(body.body) : undefined,
      redirect: "error",
    });
    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: {
        ...SECURITY_HEADERS,
        "Content-Type": "application/json",
      },
    });
  } catch {
    return json({ error: "Failed to reach upstream provider." }, 502);
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === "POST" && url.pathname.startsWith("/api/")) {
      const origin = req.headers.get("origin");
      if (origin && origin !== url.origin) return json({error:"Origin mismatch."},403);
      if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json")
        return json({error:"Use JSON."},415);
      if (Number(req.headers.get("content-length")) > 131072) return json({error:"Request too large."},413);
      const reader = req.body?.getReader();
      if (!reader) return json({error:"Missing input."},400);
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const {done,value} = await reader.read();
        if(done) break;
        size += value.byteLength;
        if(size > 131072) { await reader.cancel(); return json({error:"Request too large."},413); }
        chunks.push(value);
      }
      const buf = new Uint8Array(size);
      let offset = 0;
      for(const chunk of chunks){buf.set(chunk,offset);offset+=chunk.byteLength}
      req = new Request(req.url,{method:"POST",headers:req.headers,body:buf});
    }
    if (url.pathname === "/api/status" && req.method === "GET") {
      return json({
        online: Boolean(env.AI),
        proxy: true,
        models: WORKER_MODELS,
        harnesses: Object.keys(HARNESS_PROMPTS),
      });
    }

    if (url.pathname === "/api/chat" && req.method === "POST") {
      return handleChat(req, env);
    }

    if (url.pathname === "/api/proxy" && req.method === "POST") {
      return handleProxy(req);
    }

    const assetRes = await env.ASSETS.fetch(req);
    if (url.pathname.startsWith("/app/")) {
      const headers = new Headers(assetRes.headers);
      headers.set("Content-Security-Policy", APP_CSP);
      headers.set("X-Frame-Options", "DENY");
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("Referrer-Policy", "no-referrer");
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }
    return assetRes;
  },
};

// A single SQLite-backed Durable Object serializes reservations across edge locations.
// Only the UTC day and running estimate are retained. No prompts, user identifiers or keys.
export class CloudAllowance {
  constructor(private state: {storage:{get<T>(key:string):Promise<T|undefined>,put(key:string,value:unknown):Promise<void>}}) {}
  async fetch(req:Request) {
    const units=Number(new URL(req.url).searchParams.get("units"));
    const day=new Date().toISOString().slice(0,10);
    const previous=await this.state.storage.get<{day:string,spent:number}>("usage");
    const spent=(previous?.day===day ? previous.spent : 0)+units;
    if(!Number.isSafeInteger(units)||units<=0||spent>4500)return new Response(null,{status:429});
    await this.state.storage.put("usage",{day,spent});
    return new Response(null,{status:204});
  }
}
