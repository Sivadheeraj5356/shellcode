# Shellcode

Work with coding models in a browser or run installed coding assistants through a local workspace. Start with an on-device model, switch to a hosted API, or use a CLI that already has its own sign-in.

[Open workspace](https://shellcode.sivadheeraj5356.workers.dev/app/) · [Product overview](https://shellcode.sivadheeraj5356.workers.dev/) · [Terminal setup](#install-and-run)

![Shellcode workspace with a thread sidebar, model selector and code composer](docs/img/workspace.png)

## Choose a connection

| Path | Setup | Where it runs |
| --- | --- | --- |
| Qwen2.5 Coder 0.5B | Confirm the initial model download. Allow several hundred MB and time for CPU inference. | In the browser, without an API key |
| OpenRouter Free | Enter an OpenRouter key and use the fixed `openrouter/free` route. | OpenRouter, subject to its free quota |
| OpenCode free catalog | From the local workspace open **Installed CLIs → OpenCode → Discover free models**. | Local CLI with a fresh price check before each model call |
| Ollama or LM Studio | Start the server and choose a model exposed by its OpenAI-compatible endpoint. | Your local model server |
| Provider API | Pick Gemini, Groq, Cerebras, Mistral, Hugging Face, GitHub Models, Fireworks, OpenAI, Anthropic or a compatible endpoint. | Direct browser request to the selected provider |
| Vendor CLI | Install and authenticate the CLI, then start the local workspace. | Your computer, with the vendor’s permissions and billing |

## Local workspace

Install [Bun](https://bun.sh/) and run the following commands.

```sh
git clone https://github.com/Sivadheeraj5356/shellcode.git
cd shellcode
bun run web
```

Open the private loopback URL printed by Bun and choose **Local CLIs**. The hosted website cannot start programs on your machine. The local server only lists supported executables, checks its session and origin, and requires approval before running a prompt. Reopen the original terminal link after reloading.

Supported adapters include Codex, Claude Code, Cursor, Antigravity, Gemini CLI, OpenCode, Aider and Goose. A detected binary may still need sign-in. Configure subscriptions in the vendor CLI. Browser API credentials are separate.

## Working with threads

Use **Ctrl/Cmd + K** for a new thread, **Shift + Enter** for a newline and **Export** for a Markdown copy. Attach a small text file to insert its contents into the composer. Review the full thread before sending it to a different provider.

- Browser keys and conversations stay in page memory until reload. Exported Markdown includes prompts and replies.
- Browser requests require provider CORS support. Local network permissions may be required. Use the terminal client if browser access is blocked.
- The workspace has no automatic paid fallback. Verify quotas before approving hosted requests. Vendor CLI defaults may incur charges.
- Local CLI requests use a fresh temporary folder. This does **not** isolate the process from your computer. Use trusted inputs. For edits in a selected repository, use the terminal client.

## Development and release

Run `bun install --frozen-lockfile`, `bun run typecheck`, `bun test packages` and `bun test web.test.ts`. The workspace tests cover session checks, the file allowlist, origin validation, explicit approval and free-route restrictions. The production Worker publishes only `docs/` via [wrangler.jsonc](wrangler.jsonc). Keep the local runner off public networks.

## Terminal client

- **Swappable harnesses.** Switch between the built-in agent and Claude Code, Codex CLI, Cursor CLI, Google Antigravity CLI, Gemini CLI, OpenCode, Aider and Goose with `/harness`. Each external harness keeps its own login and keys. Shellcode only launches it headless in your project and streams its output. Because it cannot see or cap what a harness bills, an external harness is **refused by default** (every policy) unless the model is an OpenCode model that OpenCode's own catalog (`opencode models <provider> --verbose`) prices at exactly 0, checked at call time, or you pass `--ack-external-cost` for that run.
- **Free and local providers, labelled conservatively.** Local (Ollama, LM Studio) and OpenRouter models priced at 0 count as free. Gemini counts as free-tier (Google says free-tier content may be used to improve its products, and some models have no free tier). Groq, Cerebras and Mistral are marked `unverified`, because current docs did not confirm a no-card free plan (Cerebras documents trial credits that need a payment method). `unverified` is treated like paid until you list the provider in `allowFree` in your config. Any other OpenAI-compatible endpoint can be added in config. Models are discovered live from each provider because lists change often.
- **Task-aware routing.** Each request is scored (length, complexity words, files involved, stack traces, session length, earlier failures). Light work goes to a small fast model, hard work to a large one, and the choice and reasons are shown. If a model rate-limits or fails, Shellcode falls back down the chain.
- **Policies.** `free` (default) calls only free labelled models and checks this again right before every request, so a model outside the policy is never contacted and a pinned paid model is refused. `balanced` uses paid models only for heavy tasks. `quality` allows paid models everywhere. Paid providers only participate if you set their key.
- **Streaming and sessions.** Replies stream token by token. Conversations are saved to `~/.shellcode/sessions` and can be resumed with `/sessions`.
- **Permissions, honestly.** The built-in agent asks before writing files or running commands unless you turn on auto-approve (`/yolo`). The file tools refuse paths outside the project, including through symlinks. The shell tool is **not sandboxed**: an approved command can do anything you can, so read what you approve. Commands do not receive environment variables whose names contain KEY, TOKEN, SECRET, PASSWORD or AUTH. For external harnesses, `/yolo` maps only to the narrowest documented switch (for example Claude Code `acceptEdits`, Codex `--sandbox workspace-write`); Shellcode never passes a skip-all-permissions flag.

## Choosing harnesses and models

- `auto` (default) uses the built-in agent when any allowed model exists. If none does, it falls back only to an OpenCode model that OpenCode's own catalog lists at price 0 right now. It never auto-selects a harness whose price it cannot verify.
- External harnesses other than that case need a per-run confirmation (a prompt in the TUI and the terminal, or `--ack-external-cost`). The prompt is only approval UX: Shellcode cannot see their billing.
- Local servers: the `:11434` and `:1234` entries accept any OpenAI-compatible server. Add your own under `providers` in the config file with `cost: "local"` for other ports.

### Routing evaluation (`bun run packages/core/eval/routing.ts`)

Tier routing is a keyword and length heuristic. I labelled 44 prompts by hand (light, standard, heavy) and a second held-out set of 24 written after the last rule change. The labels come from the same author as the rules, so treat the numbers as optimistic, and they measure agreement with those labels, not whether a model solved the task. Before any tuning the first set scored 61% (27/44). After adjusting the rules it scores 86%, but that set was used to tune. The held-out set scores 67% (16/24) with no two-tier misses; its mistakes are mostly hard tasks routed one tier too low. Failed attempts escalate the tier, which is the safety net.

## Install and run

Requires [Bun](https://bun.sh).

```bash
bun install
bun run start            # open the interface
bun run start doctor     # what is set up, what is missing
bun run start route "refactor the auth module and fix the race in the session cache"
bun run start run -y "add input validation to parse()"
bun run start run -H aider "rename foo to bar"   # use an installed external harness
```

### Reproduce a keyless local run

```bash
# 1. a local OpenAI-compatible server on port 11434 or 1234 (Ollama, LM Studio, or llama.cpp's llama-server)
llama-server -m qwen2.5-1.5b-instruct-q4_k_m.gguf --port 11434 --jinja   # needs --jinja for tool calls
# 2. confirm Shellcode sees it
bun run start doctor
# 3. run a task (-y auto-approves edits in the current folder)
bun run start run -y "In a.txt, replace the word old with new."
```

External harnesses are separate installs with their own logins. `doctor` marks one as installed only if its binary is on PATH and `--version` exits 0, and it prints the official docs link for installing it. OpenCode needs no key for its zero-priced models (`opencode models opencode --verbose` lists their cost).

Set at least one provider key in your environment. Shellcode reads keys from environment variables and never writes them to disk:

| Provider | Variable | Cost |
| --- | --- | --- |
| OpenRouter | `OPENROUTER_API_KEY` | models priced at 0 only (free policy) |
| Groq | `GROQ_API_KEY` | free tier, rate limited |
| Gemini | `GEMINI_API_KEY` | free tier, rate limited |
| Cerebras | `CEREBRAS_API_KEY` | free tier, rate limited |
| Mistral | `MISTRAL_API_KEY` | free plan, rate limited |
| Ollama / LM Studio | none | local |
| OpenAI, Anthropic | `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | paid, ignored under `free` policy |

Free tiers have limits and can change. Check each provider's current terms.

## Config

`~/.shellcode/config.json` (override the directory with `SHELLCODE_HOME`):

```json
{
  "policy": "free",
  "harness": "auto",
  "yolo": false,
  "tierOverrides": { "groq/some-model": "heavy" },
  "providers": [
    { "id": "mine", "name": "My gateway", "baseUrl": "https://example.com/v1", "keyEnv": "MY_KEY", "cost": "free-tier", "note": "" }
  ]
}
```

## Layout

```
packages/core   providers, router, built-in agent loop, tools, harness adapters (no UI)
packages/cli    terminal UI (OpenTUI + React) and the headless commands
```

## What is verified

Run `bun run test` and `bun run typecheck`.

- Router tiering, escalation after failures, policy filtering and call-time fail-closed: unit tests and mock-server tests.
- Provider discovery, including that only zero-priced OpenRouter models are free and unverified providers need an allowlist.
- Built-in agent end to end against a mock OpenAI-compatible server: light task goes to the small model, a real file is edited, a real command runs, 429 falls back, a denied approval changes nothing, SSE streaming and streamed tool calls work.
- Symlink escape, secret-free shell environment, session save and reload.
- `shellcode run` as a real process, and the terminal UI driven through a real pseudo-terminal.
- Local OpenAI-compatible server, no account: one run against llama.cpp `llama-server` (port 11434, the address Shellcode uses for its `ollama` entry) with Qwen2.5-1.5B-Instruct Q4. The built-in agent discovered the model, streamed a reply, made one real `edit_file` call and the file changed. This is a single run on one small model, so it shows the path works, not how reliable tool use is for any model size. Real Ollama and LM Studio were not tested; they should work through the same OpenAI-compatible API but that is unverified.
- External harness adapters: the flags for all eight were checked against each vendor's official docs on 2026-10-21 (links in `shellcode doctor`) and the generated command lines are tested. Only OpenCode has been run for real (a zero-priced `opencode/*` catalog model, synthetic prompts, one reply and one file edit). Claude Code, Codex, Cursor, Antigravity, Gemini CLI, Aider and Goose were not run, so treat them as "documented, not yet exercised". The OpenCode free models are hosted by a third party, so do not send private code to them until you have read their terms. Codex and Goose model selection is not passed because no headless model flag was confirmed. A harness shows as installed only if its binary is found and `--version` succeeds.
- Not tested against any live provider (no keys were used) or with real free-tier limits.

## Known gaps

- Routing is rule-based scoring plus model-name tiering, not learned. It routes models for the built-in agent and does not switch harnesses by itself.
- Bash is unsandboxed (see above).
- Cursor CLI binary is `agent` per its docs; older installs may use `cursor-agent`.

## Notes

Shellcode started from the structure of the [Nightcode tutorial](https://github.com/code-with-antonio/nightcode) (a Bun + OpenTUI terminal app). It is a different product: no account system, billing or hosted server, and the agent, router, providers and harness layer are original code.

## Reliability features (rebuilt 2026-11-05)

New tested code, rebuilt from the recorded feature list after the original
local-only implementation (Oct 24) was lost before any push. These are
re-implementations, not recovered commits.

- **Outcome ledger.** Every built-in-agent run appends to
  `~/.shellcode/ledger.jsonl`: tier, model, fallbacks, tools used, files
  changed, outcome (`edited` / `answered` / `no-change` / `error`), wall time.
- **Persisted-change verification.** The workspace is snapshotted before and
  after each run (files up to 1MB are content-hashed, capped at 5000 files /
  64MB hashed). A run whose edit tools reported success but left no persisted
  change is recorded as `no-change`, not success. This proves a change
  landed on disk; it says nothing about whether the change is correct.
- **Model failure cooldown.** A model that fails with a retryable error is
  cooled down with exponential backoff (1, 2, 4 ... minutes, capped at 60,
  persisted in `~/.shellcode/cooldowns.json`). Later runs skip cooling models
  when another chain model is available; a successful call clears the record.
  Cooldown is a preference, never a policy gate.
- **Escalation.** Failed attempts (`error` / `no-change`) at the same task in
  the last 24h raise the routing tier on the next attempt via the existing
  `previousFailures` signal. A successful answer without edits is not a
  failure.

Verification status, stated plainly:
- 55 automated tests green (27 original + 21 synthetic harness-adapter wiring
  proofs + 7 ledger/cooldown/snapshot tests), typecheck clean.
- Harness adapters are verified against STUB binaries that record argv - the
  spawn wiring, flag mapping and cost gate are proven; real vendor CLIs with
  real accounts have NOT been run.
- Live free-tier Gemini path verified 2026-11-05: doctor discovered 41 models;
  a real read/edit/verify task completed through the built-in agent with one
  observed HTTP 500 handled by the fallback chain.
- OpenRouter free path verified Oct 24 (see git history notes); not re-run.

## Accounts, free models and request limits

Run these with the Shellcode CLI (from source, replace shellcode with bun run packages/cli/src/index.tsx).

```sh
shellcode accounts
shellcode connect codex
shellcode connect claude-code
shellcode free-models
shellcode run -H opencode -m opencode/deepseek-v4.1-flash-free "Explain the failing test"
shellcode pool ollama,lmstudio,openrouter
shellcode pool ollama,openrouter --calls 5 --output 2048 -- "Explain the failing test"
```

Choose one provider at a time for login. Codex, Claude Code, Cursor and OpenCode use their own installed CLI to sign in. Shellcode never needs to copy subscription tokens. To run an existing subscription use `shellcode run -H codex "your task"` or `-H claude-code`. Read the per-run cost prompt. The CLI can use its own settings or API keys, so check the vendor account first. A subscription and a free API allowance are different. Nothing automatically falls back from a pool to a paid plan.

The free-models command checks OpenCode input, output and cache prices live. The example model can disappear. Use a currently listed ID. A pool only contacts the selected providers. Without a task it lists the current eligible models. Cloud fallback can send the conversation and tool results to another selected provider. Choose local servers only for private material.

For another OpenAI-compatible service with a /models endpoint:

```sh
shellcode endpoint lab https://your-provider.example/v1
# Set SHELLCODE_LAB_KEY outside Shellcode in your environment.
shellcode pool lab --tier lab --calls 3 --output 1024 -- "Summarize the project"
```

Replace the example URL with a trusted service. Only use --tier when the account is limited to free usage for every accessible model. The flag is a per-run assertion. Shellcode cannot see your remaining credit balance. Without --tier, the pool admits local models and zero-priced catalog entries. The regular run command retains its existing policy settings. Pool limits count completion attempts including retries and cap requested output tokens per attempt. They do not limit input tokens or vendor-managed CLI billing.
