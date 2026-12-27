import { which, opencodeZeroPricedModels, connect, poolModels, boundedFetch, customEndpoint, loadConfig, saveConfig, harnessStatus, CLI_HARNESSES, runNative, scoreTask } from "@shellcode/core";

export async function accountCommand(cmd: string, args: string[]) {
  if (cmd === "free-models") {
    const bin = await which("opencode");
    if (!bin) throw Error("Install OpenCode to use its catalog");
    const list = await opencodeZeroPricedModels(bin);
    if (!list.length) throw Error("No verified zero-price tool models found");
    for (const id of list) console.log(id);
    return;
  }
  if (cmd === "accounts") {
    const status = await harnessStatus();
    for (const h of CLI_HARNESSES) {
      const found = status.find(s => s.id === h.id);
      console.log(h.id + " | " + (found?.ready ? "installed" : "unavailable") + " | " + h.auth);
    }
    console.log("Vendor sign-in and quota remain with each CLI. Installation alone does not confirm access.");
    return;
  }
  if (cmd === "connect") {
    if (args.length !== 1) throw Error("connect <codex|claude-code|cursor|opencode>");
    return connect(args[0]!);
  }
  const cfg = await loadConfig();
  if (cmd === "endpoint") {
    if (args.length !== 2) throw Error("endpoint <id> <base-url>");
    const p = customEndpoint(args[0]!, args[1]!);
    if (cfg.providers.some(existing => existing.id === p.id)) throw Error("Endpoint already exists");
    await saveConfig({...cfg, providers:[...cfg.providers, p]});
    console.log(p.keyEnv ? "Set " + p.keyEnv + " in your shell. Never paste keys into arguments." : "Local endpoint added");
    return;
  }
  const [list, ...rest] = args;
  if (!list) throw Error("pool <provider,...> [--tier <id>] [--calls N] [--output N] [-- task]");
  const tier: string[] = [];
  let calls = 5, output = 2048;
  while (rest.length && rest[0] !== "--") {
    const k = rest.shift(), v = rest.shift();
    if (!v) throw Error("Missing value");
    if (k === "--calls") calls = Number(v);
    else if (k === "--output") output = Number(v);
    else if (k === "--tier" && list.split(",").includes(v)) tier.push(v);
    else throw Error("Invalid option or unselected provider");
  }
  const send = boundedFetch(calls, output);
  const models = await poolModels(cfg, list, tier);
  if (!models.length) throw Error("No eligible models. Check account keys, local servers and tier eligibility.");
  if (!rest.length) {
    for (const m of models) console.log(m.provider + "/" + m.id + " | " + m.cost);
    return;
  }
  const prompt = rest.slice(1).join(" ").trim();
  if (!prompt) throw Error("Missing task");
  const target = scoreTask({prompt}).tier;
  const chain = models.sort((a,b) => Number(b.tier === target) - Number(a.tier === target));
  const approve = async (what:string) => {
    if (!process.stdin.isTTY) return false;
    process.stderr.write("Allow " + what + "? [y/N] ");
    return new Promise<boolean>(resolve => process.stdin.once("data", d => resolve(/^y/i.test(String(d)))));
  };
  let tokens = 0;
  for await (const e of runNative({prompt, chain, policy:"free", tier:target, fetchImpl:send,
    tool:{cwd:process.cwd(), yolo:false, approve}, extraProviders:cfg.providers})) {
    if (e.type === "text") process.stdout.write(e.text);
    if (e.type === "usage") { tokens += e.inputTokens + e.outputTokens; console.error(e.model, "reported tokens so far", tokens); }
    if (e.type === "fallback") console.error("Trying", e.to);
    if (e.type === "error") { console.error(e.message); process.exitCode = 1; }
  }
}
