Prompt Optimizer refines rough requirements into clear, verifiable prompts directly inside Paseo composers without sending them automatically.

## How it works

In any agent, draft, or New workspace composer, click Optimize (or press Mod+Shift+E in an active agent) to rewrite the current draft in place, with a conditional Undo button beside it to restore the original text. When a draft is present in an active agent tab, an Optimize Studio pill also appears above the composer with automatic workspace context binding, preset selection, target-model style adaptation, and quick-fill inputs for genuinely missing details.

Large fenced code blocks and multi-line stack traces are supplied to the optimizer as read-only reference blocks and restored locally after rewriting, keeping responses fast and code or logs unchanged.

## Setup

Requires Paseo 0.21.5 or later.

By default, the engine is set to Automatic: it uses an OpenAI-compatible or Anthropic HTTP API when `OPENAI_API_KEY` or `ANTHROPIC_API_KEY` is present on the daemon host, or falls back to an available local CLI (`agy`, `claude`, or `codex`). You can select an explicit engine, model, custom base URL, API key environment variable name, preset, preview modal, or optional sidebar shortcut under Settings > Plugins > Prompt Optimizer.

## Capabilities, data access, and limits

- Reads the active composer draft and basic agent metadata (context, provider, model, mode) only when you trigger optimization.
- When workspace context is enabled, reads up to 4 KB of root `AGENTS.md` or `CLAUDE.md`, build and test script names from root manifest files, and `git status --short` from the selected workspace directory. Does not scan repository source files.
- Sends the draft and lightweight workspace summary to your configured HTTP endpoint or local CLI. Prompts containing suspected private keys or API tokens are blocked before sending by default.
- Stores only non-secret preferences in host-scoped plugin settings; API keys are read from daemon environment variables at request time. Recent optimization history and undo entries remain in client memory only and clear on reload.
- Never submits a prompt to an agent automatically. Does not inject inline buttons into third-party plugin surfaces that render custom composers; enable the optional sidebar shortcut in settings if you want quick access there.
