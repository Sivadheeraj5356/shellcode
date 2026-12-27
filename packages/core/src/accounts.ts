import { spawn } from "node:child_process";
import { CLI_HARNESSES, which } from "./harness/cli";
import { PROVIDERS, discoverModels, type ProviderSpec } from "./providers";
import type { Config } from "./config";
import type { ModelInfo } from "./types";

const logins: Record<string, string[]> = {
  codex: ["login"], "claude-code": ["auth", "login"], cursor: ["login"],
  opencode: ["auth", "login"],
};

export function loginCommand(id: string) {
  const harness = CLI_HARNESSES.find(h => h.id === id);
  if (!harness || !Object.hasOwn(logins, id)) throw Error("Choose codex, claude-code, cursor or opencode");
  return { bin: harness.bin, args: logins[id]! };
}

// The vendor owns OAuth and token refresh. Never import its credentials.
export async function connect(id: string) {
  const spec = loginCommand(id);
  const bin = await which(spec.bin);
  if (!bin) throw Error("Install " + spec.bin + " before signing in");
  return new Promise<void>((resolve, reject) => {
    const proc = spawn(bin, spec.args, { stdio: "inherit", shell: false });
    proc.once("error", reject);
    proc.once("exit", code => code === 0 ? resolve() : reject(Error("Login cancelled or failed")));
  });
}

export function customEndpoint(id: string, address: string): ProviderSpec {
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(id) || PROVIDERS.some(p => p.id === id))
    throw Error("Choose a unique lowercase provider id");
  const url = new URL(address);
  const local = ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash ||
      !(url.protocol === "https:" || (local && url.protocol === "http:")))
    throw Error("Use HTTPS or a loopback server, without credentials, query or fragment");
  return { id, name: id, baseUrl: url.href.replace(/\/$/, ""),
    keyEnv: local ? null : "SHELLCODE_" + id.toUpperCase().replaceAll("-", "_") + "_KEY",
    cost: local ? "local" : "unverified", note: "User-configured compatible endpoint" };
}

export function parsePool(list: string) {
  const ids = list.split(",");
  if (ids.length < 1 || ids.some(id => !/^[a-z][a-z0-9-]*$/.test(id)) ||
      new Set(ids).size !== ids.length) throw Error("Expected distinct comma-separated provider IDs");
  return ids;
}

export async function poolModels(cfg: Config, list: string, confirmed: string[] = [],
    env = process.env, fetchImpl?: typeof fetch): Promise<ModelInfo[]> {
  const ids = parsePool(list);
  const specs = ids.map(id => {
    const matches = [...PROVIDERS, ...cfg.providers].filter(p => p.id === id);
    if (matches.length !== 1) throw Error("Unknown or ambiguous provider: " + id);
    return matches[0]!;
  });
  const groups = await Promise.all(specs.map(async p => {
    try {
      const models = await discoverModels(p, {env, fetchImpl, allowFree: confirmed, tierOverrides: cfg.tierOverrides});
      return models.filter(m => m.cost === "local" || m.cost === "free" ||
        (confirmed.includes(p.id) && m.cost === "free-tier"));
    } catch { return []; }
  }));
  // Round robin across the selected providers so a single exhausted account
  // cannot use up all attempts on similar models.
  const pool: ModelInfo[] = [];
  for (let i = 0; groups.some(g => i < g.length); i++)
    for (const g of groups) if (g[i]) pool.push(g[i]!);
  return pool;
}

export function boundedFetch(maxCalls: number, maxOutput: number, send: typeof fetch = fetch) {
  if (![maxCalls, maxOutput].every(x => Number.isSafeInteger(x) && x > 0))
    throw Error("Limits must be positive integers");
  let remaining = maxCalls;
  return (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (init?.method !== "POST" || typeof init.body !== "string") throw Error("Expected chat POST");
    if (remaining <= 0) return new Response("Pool request limit reached", {status: 400});
    remaining--;
    const body = JSON.parse(init.body);
    body.max_tokens = maxOutput;
    return send(url, {...init, redirect: "error", body: JSON.stringify(body)});
  }) as typeof fetch;
}
