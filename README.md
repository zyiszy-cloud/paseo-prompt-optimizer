# Prompt Optimizer for Paseo

A Paseo plugin that refines rough engineering drafts into clear, verifiable coding-agent prompts directly inside the Paseo composer.

## Features

- **Native composer integration**: Inline **Optimize** action and conditional **Undo** button in agent, draft, and New workspace composers, plus keyboard shortcut `Mod+Shift+E` and Command Center actions.
- **Composer pill with automatic workspace binding**: An **Optimize Studio** pill above active agent composers automatically reads the agent's exact workspace and draft for preset switching, gap filling, and one-click apply.
- **Model-aware prompt adaptation**: Automatically adapts phrasing for Claude Code (calm positive framing, Explore → Plan → Code, executable checks), OpenAI Codex (no CoT filler, strict scope and non-goals), and Gemini / Antigravity (concise brief + hard technical spec).
- **Clarifying gap quick-fill**: Surfaces up to 3 genuinely missing critical details as inline inputs that merge and re-optimize in one click instead of guessing unseen requirements.
- **Lightweight workspace context (<50ms)**: Reads root `AGENTS.md` / `CLAUDE.md` excerpts, verified build/test scripts (`package.json`, `Makefile`, `go.mod`, `Cargo.toml`, `pyproject.toml`), and `git status --short` without indexing the full repository.
- **Full-read placeholder shielding**: Large fenced code blocks and multi-line stack traces are provided to the optimizer as read-only reference context and restored deterministically so long inputs stay fast and byte-exact.
- **Privacy safeguards**: Blocks suspected private keys or API tokens before outbound transmission, reads HTTP API keys strictly from daemon environment variables, uses stdin for `claude`/`codex` CLIs, and auto-cleans ephemeral `agy` sessions.

## Development

```bash
npm install
npm run typecheck
npm test
paseo plugin install /absolute/path/to/prompt-optimizer
```

## License

MIT
