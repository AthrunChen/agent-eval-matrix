# Agent Eval Matrix

Zero-dependency multi-model LLM evaluation harness that benchmarks **structured JSON accuracy**, **function tool-calling fidelity**, **regex/content assertions**, **latency**, and **USD cost** side-by-side across flagship and budget models through a single OpenAI-compatible gateway.

> Runs on Node.js 20+ with **zero `npm install`**. Defaults to [Ainestra Cloud](https://ainestracloud.com/?utm_source=github&utm_medium=oss&utm_campaign=agent-eval-matrix) (`https://api.ainestracloud.com/v1` — access **Claude 5.6, GPT-6.3/6.2, Gemini 4/3.8, DeepSeek V4.1, GLM 5.3, Kimi K3/K2.7-Code, Qwen 3.8 Max, and MiniMax M3** behind one API key; see [API docs](https://docs.ainestracloud.com/?utm_source=github&utm_medium=oss&utm_campaign=agent-eval-matrix)), or pass any `--base-url`.

## Why Agent Eval Matrix?

Before routing coding-agent or production traffic from frontier flagship models (`claude-opus-5-6` / `claude-sonnet-5-6` / `gpt-6.3-astra`) to high-value alternatives (`deepseek-v4.1-flash`, `gemini-3.8-flash`, `glm-5.3-flash`, `kimi-k2.7-code`, `qwen-3.8-max`, `minimax-m3`), you need reproducible proof on **your own prompts**:

- **4 Deterministic Graders** (no flaky LLM-as-judge needed):
  - `jsonSchema` — parses raw or fenced ```json outputs and checks required keys, types, and enums
  - `toolCall` — verifies exact function tool name and required JSON arguments
  - `contains` / `notContains` / `regex` — verifies security/code-review invariants
  - `maxLatencyMs` — enforces per-case latency budgets
- **Automatic Best-Value Routing Recommendation**: Ranks models by pass rate first, then USD cost and latency, showing exact `% cost savings` vs the priciest model at matching accuracy.
- **CI-Ready Outputs**: Markdown leaderboard (`--format md`), spreadsheet CSV (`--format csv`), and JSON (`--format json`), plus `--min-pass-rate <pct>` CI gate (exit code `2`).

## Quick Start (No npm Registry Required)

```bash
# 1. Run an instant zero-key offline demo across 4 simulated models
npx -y github:AthrunChen/agent-eval-matrix demo

# 2. Generate a starter evaluation suite JSON file
npx -y github:AthrunChen/agent-eval-matrix scaffold ./eval-suite.json

# 3. Benchmark multiple frontier models live via Ainestra Cloud (single API key)
AINESTRA_API_KEY="<YOUR_API_KEY>" \
  npx -y github:AthrunChen/agent-eval-matrix run ./eval-suite.json \
  --models claude-sonnet-5-6,gpt-6.3-astra,gemini-4-carbon,deepseek-v4.1-flash,glm-5.3-flash,kimi-k2.7-code \
  --concurrency 4 \
  --min-pass-rate 90

# 4. Export CSV for spreadsheet analysis
AINESTRA_API_KEY="<YOUR_API_KEY>" \
  npx -y github:AthrunChen/agent-eval-matrix run ./eval-suite.json \
  --models claude-opus-5-6,deepseek-v4.1-flash \
  --format csv > results.csv
```

Or clone and run directly with Node.js 20+:

```bash
git clone https://github.com/AthrunChen/agent-eval-matrix.git
cd agent-eval-matrix
node bin/agent-eval-matrix.mjs demo
```

## Testing

```bash
npm test
```

All tests run locally against an ephemeral mock OpenAI gateway using Node's built-in `node:test`.

## Related Open-Source Tools

- [multi-agent-gateway-starter](https://github.com/AthrunChen/multi-agent-gateway-starter) — Polyglot Python/TS starter kit & CLI for OpenAI Agents SDK, LangGraph, Pydantic AI, Vercel AI SDK & Anthropic SDK
- [toonflow-media-bridge](https://github.com/AthrunChen/toonflow-media-bridge) — Unified Text/Image/Video bridge & MCP server for Toonflow AI short-drama workflows
- [llm-gateway-smoke](https://github.com/AthrunChen/llm-gateway-smoke) — Multi-protocol conformance, SSE TTFT & failover smoke verifier with JUnit XML CI reports
- [prompt-cache-radar](https://github.com/AthrunChen/prompt-cache-radar) — Local diagnostic proxy & MCP server inspecting Anthropic/OpenAI prompt cache hit rates and prefix drift
- [mcp-tool-token-budget](https://github.com/AthrunChen/mcp-tool-token-budget) — CLI & MCP server auditing MCP tool schemas for context-window token bloat and CI budgets
- [hyperframes-ai-assets](https://github.com/AthrunChen/hyperframes-ai-assets) — Declarative AI visual asset generator, lockfile cache & MCP server for HyperFrames / HTML video compositions
- [coding-agent-env-setup](https://github.com/AthrunChen/coding-agent-env-setup) — One-command config doctor for Claude Code, Codex, Cline, and OpenCode
- [ai-model-price-bench](https://github.com/AthrunChen/ai-model-price-bench) — Real-time LLM pricing & latency benchmarking CLI
- [ainestra-multimodal-mcp](https://github.com/AthrunChen/ainestra-multimodal-mcp) — MCP server for unified image, video, music, and 3D generation
- [ainestra-cli](https://github.com/AthrunChen/ainestra-cli) — Terminal CLI for multi-vendor LLM chat and multimodal workflows
- [storyboard-asset-kit](https://github.com/AthrunChen/storyboard-asset-kit) — Multimodal storyboard-to-video asset pipeline CLI
## License

MIT © 2026 AthrunChen
