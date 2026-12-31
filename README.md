<div align="center">

<img src="docs/app/icon.svg" alt="Shellcode" width="56" height="56" />

# Shellcode

**One shell for every coding agent.**  
Route coding tasks across browser models, local servers, free-tier APIs, and installed CLI harnesses — with fail-closed cost guards and deterministic task routing.

[![CI](https://github.com/Sivadheeraj5356/shellcode/actions/workflows/test.yml/badge.svg)](https://github.com/Sivadheeraj5356/shellcode/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-b8f28a.svg)](LICENSE)
[![Runtime: Bun](https://img.shields.io/badge/Runtime-Bun_1.3+-13161b.svg?logo=bun&logoColor=white)](https://bun.sh)

[**Open Live Workspace**](https://shellcode.sivadheeraj5356.workers.dev/app/) · [**Product Overview**](https://shellcode.sivadheeraj5356.workers.dev/) · [**Quickstart**](#quickstart) · [**Architecture**](#architecture) · [**CLI Reference**](#cli-reference)

</div>

---

![Shellcode Workspace](docs/img/workspace.png)

## Why Shellcode

Modern coding workflows are fragmented across vendor CLIs, local model servers, and rate-limited cloud APIs. Shellcode gives you a single terminal and browser interface over all of them without locking you into one provider or silently spending money on paid routes.

- **Swappable harnesses.** Run the built-in coding agent or switch seamlessly to **Claude Code, Codex CLI, Cursor CLI, Antigravity CLI, Gemini CLI, OpenCode, Aider, or Goose** using each CLI's existing sign-in.
- **Task-aware routing.** Scores prompt length, complexity terms, stack traces, file counts, and recent failures into `light`, `standard`, or `heavy` tiers — sending simple edits to fast small models and hard debugging to stronger ones.
- **Fail-closed cost guards.** Policies (`free`, `balanced`, `quality`) are enforced right before every model call. External CLIs with opaque billing are refused by default unless explicitly acknowledged or verified at `$0` live via OpenCode's catalog.
- **Honest reliability tracking.** Every built-in agent run hashes workspace files before and after execution, logs outcomes to `~/.shellcode/ledger.jsonl`, cools down flaky models with exponential backoff, and escalates failed attempts automatically.

![Shellcode Overview and Interactive Router](docs/img/overview.png)

---

## Before sending code

Browser profiles provide workflow instructions to the selected model. Actual vendor executables require the local bridge. Check file contents before sharing and keep private keys outside the workspace.

Cloud requests share an estimated daily allowance of 4,500 neurons in this deployment. Each attempted model call reserves its estimate in a single Durable Object. The estimate resets at midnight UTC. This limit covers Shellcode alone. Other Workers on the account use the same Cloudflare quota. Check [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) before self-hosting.

## Quickstart

### 1. Online Browser Workspace (Zero Download, Zero API Key)

Open [**shellcode.sivadheeraj5356.workers.dev/app/**](https://shellcode.sivadheeraj5356.workers.dev/app/) (or deploy to your own Cloudflare Workers account with `npx wrangler deploy`) to start coding immediately:

- **Shellcode Cloud Free (Cloudflare Workers AI):** Automatically routes prompts across `Llama 3.1 8B` (`light`), `Qwen 2.5 Coder 32B` (`standard`), and `Llama 3.3 70B` (`heavy`) with zero downloads and zero API keys.
- **In-browser Harness Workspace:** Switch between **Shellcode Auto, Claude Code, Codex, Antigravity, OpenCode, Cursor, Gemini CLI, and Aider** workflow modes against a built-in virtual file workspace, import public GitHub repos (`owner/repo`), and review/apply proposed file diffs with one click.
- **Provider keys** stay in page memory and go directly to your provider by default. If you enable the relay, the Shellcode Worker receives your credentials and request before forwarding them. Failed direct requests never trigger relay retries.
- **Optional Offline Mode:** Switch to **Qwen2.5 Coder 0.5B (Offline)** to run in WebAssembly when disconnected.

### 2. Local Web Workspace (with Installed CLI Bridge)

Requires [Bun](https://bun.sh/) `>= 1.3`.

```sh
git clone https://github.com/Sivadheeraj5356/shellcode.git
cd shellcode
bun install
bun run web
```

Open the private `http://127.0.0.1:<port>/#session=<token>` URL printed by Bun and open **Local CLIs**. The bridge binds strictly to loopback, validates session tokens and origins, and requires explicit approval before running any prompt.

### 3. Terminal Agent & Headless CLI

```sh
bun run start                              # Launch the interactive terminal UI
bun run start doctor                       # Inspect detected local servers, keys, and CLIs
bun run start route "fix race condition"   # Preview task tier and fallback chain
bun run start run -y "add validation"      # Run built-in agent with auto-approved edits
bun run start run -H aider "rename foo"    # Delegate to an installed external harness
```

#### Keyless Local Run (Zero Accounts)

```sh
# 1. Start any local OpenAI-compatible server on port 11434 or 1234 (Ollama, LM Studio, or llama-server)
llama-server -m qwen2.5-1.5b-instruct-q4_k_m.gguf --port 11434 --jinja

# 2. Verify discovery
bun run start doctor

# 3. Execute a task in the current directory
bun run start run -y "In a.txt, replace the word old with new."
```

---

## Connection Paths & Cost Guarantees

| Path | Where It Runs | Cost Label | Setup |
| --- | --- | --- | --- |
| **Shellcode Cloud Free** | Cloudflare Workers AI (`8B` / `Qwen 32B` / `70B`) | `free` (Instant) | Zero download, zero API key; auto-routed by complexity |
| **Qwen2.5 Coder 0.5B (Offline)** | In-browser WebAssembly | `local` (Offline) | Optional offline fallback (~350 MB one-time download) |
| **Ollama / LM Studio / llama.cpp** | `127.0.0.1:11434` / `:1234` | `local` (Free) | Start local OpenAI-compatible server |
| **OpenRouter Free** | OpenRouter API | `free` | `OPENROUTER_API_KEY` — only zero-priced models allowed under `free` |
| **OpenCode Free Catalog** | Local CLI bridge | `free` ($0 live check) | Verified live via `opencode models <provider> --verbose` before every call |
| **Google Gemini** | Gemini API | `free-tier` | `GEMINI_API_KEY` (check Google free-tier terms & rate limits) |
| **Groq / Cerebras / Mistral** | Provider API | `unverified` | Treated as paid under `free` policy until explicitly added to `allowFree` |
| **OpenAI / Anthropic / Fireworks** | Provider API | `paid` | `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` — ignored under `free` policy |
| **Vendor CLIs (8 adapters)** | Local machine | External | Refused by default until confirmed interactively or via `--ack-external-cost` |

> [!IMPORTANT]
> Shellcode **never** silently falls back from a free route or bounded pool to a paid plan, and never writes API keys to disk (CLI keys are read from environment variables; browser keys stay in page memory until reload).

---

## Supported External Harnesses

All eight adapter command lines are verified against vendor documentation and tested with stub binaries. Shellcode never passes skip-all-permissions flags — `/yolo` maps only to the narrowest documented edit switch.

| Harness | Binary | Narrow `/yolo` Mapping | Notes |
| --- | --- | --- | --- |
| **Claude Code** | `claude` | `--permission-mode acceptEdits` | Uses your existing Claude CLI login |
| **Codex CLI** | `codex` | `--sandbox workspace-write` | Uses `--sandbox read-only` in local web bridge |
| **Cursor CLI** | `agent` | Documented headless flags | Older installs may use `cursor-agent` |
| **Antigravity CLI** | `antigravity` | Documented headless flags | Uses local CLI auth |
| **Gemini CLI** | `gemini` | Documented headless flags | Supports `-m <model>` |
| **OpenCode** | `opencode` | Documented headless flags | Supports live zero-price model discovery |
| **Aider** | `aider` | `--yes-always` (CLI) | Uses `--no-git --dry-run` in local web bridge |
| **Goose** | `goose` | Documented headless flags | Supports `--provider` / `--model` pin |

---

## Architecture

```mermaid
flowchart LR
  UI["Browser Workspace (/app)\nor Terminal TUI (packages/cli)"] --> Core["Core Router & Policy Gate\n(packages/core)"]
  Core -->|"scoreTask + fail-closed policy"| Native["Built-in Coding Agent\n(SSE streaming + file/shell tools)"]
  Core -->|"explicit approval / live $0 check"| Harnesses["8 External CLI Adapters\n(Claude, Codex, Cursor, OpenCode...)"]
  Native --> Providers["Local Servers (Ollama / LM Studio)\n& Cloud APIs (OpenRouter, Gemini, BYOK)"]
  Native --> Reliability["Outcome Ledger · Workspace Snapshots\nExponential Model Cooldown"]
```

### Repository Layout

```text
packages/core    Providers, deterministic router, policy gates, agent loop, tools,
                 8 harness adapters, outcome ledger, snapshots, cooldowns (zero UI)
packages/cli     Interactive terminal UI (OpenTUI + React) and headless CLI commands
worker.ts        Cloudflare Worker: Workers AI task-routed /api/chat, allowlisted /api/proxy, strict /app/* CSP
web.ts           Loopback local bridge (127.0.0.1, Bearer session auth, strict CSP)
docs/            Static overview page (docs/index.html) and browser workspace (docs/app/)
wrangler.jsonc   Cloudflare Workers + Workers AI + static assets deployment
```

---

## Task-Aware Routing & Reliability

### Deterministic Scoring (`packages/core/src/router.ts`)

Each prompt is scored locally using prompt length, complexity keywords (`refactor`, `race condition`, `architecture`, etc.), diagnostic/testing signals, code blocks or stack traces, attached file count, session length, and prior failures:

- **`light`** (`score <= -1`): fast, small local or zero-priced models
- **`standard`** (`0..1`): balanced mid-tier models
- **`heavy`** (`score >= 2`): strongest models permitted by the active policy

> **Routing eval (`bun run packages/core/eval/routing.ts`):** On 44 author-labelled prompts the tuned heuristic scores **86%**, and on a separate 24-prompt held-out set it scores **67% (16/24)** with zero two-tier misses. Failed attempts automatically escalate the tier on retry.

### Reliability Primitives

- **Outcome ledger (`~/.shellcode/ledger.jsonl`):** Records tier, model, fallbacks, tools called, files modified, wall time, and outcome (`edited`, `answered`, `no-change`, `error`).
- **Persisted-change verification:** Hashes workspace files before and after runs (up to 1 MB per file, capped at 5,000 files / 64 MB). If edit tools claim success without changing disk state, the run logs as `no-change`.
- **Model failure cooldown (`~/.shellcode/cooldowns.json`):** Retryable failures apply exponential backoff (1, 2, 4 … capped at 60 minutes) so subsequent runs skip unhealthy models while healthy fallbacks exist.

---

## CLI Reference

When running from source, replace `shellcode` with `bun run start`:

```sh
# Diagnostics & inspection
shellcode doctor                                        # Show local servers, keys, and ready CLIs
shellcode accounts                                      # Inspect configured providers & CLI sign-ins
shellcode free-models                                   # Query live zero-priced models (OpenCode)
shellcode route "refactor auth and fix session race"    # Explain routing decision & chain

# Connecting harnesses & custom OpenAI-compatible endpoints
shellcode connect codex
shellcode connect claude-code
shellcode endpoint lab https://your-provider.example/v1

# Running tasks & bounded free pools
shellcode run -y "add boundary tests for parse()"
shellcode run -H opencode -m opencode/<free-model-id> "explain the failing test"
shellcode pool ollama,lmstudio,openrouter --calls 5 --output 2048 -- "explain the failing test"
```

### Configuration (`~/.shellcode/config.json`)

Override the config directory with `SHELLCODE_HOME`:

```json
{
  "policy": "free",
  "harness": "auto",
  "yolo": false,
  "allowFree": [],
  "tierOverrides": {
    "groq/some-model": "heavy"
  },
  "providers": [
    {
      "id": "mine",
      "name": "My Gateway",
      "baseUrl": "https://example.com/v1",
      "keyEnv": "MY_KEY",
      "cost": "free-tier",
      "note": ""
    }
  ]
}
```

---

## Security & Honest Boundaries

- **File boundaries:** Built-in file tools reject paths outside the project root, including symlinks that resolve outside the workspace.
- **Secret redaction:** Built-in shell commands never receive environment variables whose names contain `KEY`, `TOKEN`, `SECRET`, `PASSWORD`, or `AUTH`.
- **Strict web security:** `/app/*` ships with `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, and strict `Content-Security-Policy` (no inline scripts or styles). The local bridge serves only a fixed 6-file UI allowlist.
- **Not a sandbox:** Approved built-in shell commands and local CLI runs execute with your user permissions (the local web bridge runs CLIs in a fresh temporary directory, which is **not** a security sandbox). Review prompts and commands before approving.

---

## Verification

Run the full typecheck and test suite across `packages/core`, `packages/cli`, and `web.test.ts`:

```sh
bun install --frozen-lockfile
bun run typecheck
bun run test
```

- **Automated checks** cover task routing, local CLI approvals, model selection, the daily cloud allowance, proxy restrictions and response headers. Run bun run test to reproduce them.
- **Live runtime checks:** Verified end-to-end against local `llama-server` (Qwen2.5-1.5B-Instruct Q4), live OpenCode zero-priced catalog, and live free-tier Gemini (including automatic HTTP 500 fallback).
- **What is not yet live-tested:** Vendor CLIs other than OpenCode are proven via stub-binary argv/cost-gate tests rather than paid vendor accounts; real Ollama and LM Studio servers share the tested OpenAI-compatible path.

---

## Contributing & License

Pull requests and issues are welcome. Before opening a PR, run `bun run typecheck` and `bun run test` and verify both desktop and mobile viewports if modifying `docs/`.

Released under the [MIT License](LICENSE). Shellcode started from the structure of the [Nightcode](https://github.com/code-with-antonio/nightcode) Bun + OpenTUI project; the router, providers, policy guards, reliability ledger, harness adapters, and browser workspace are original code.
