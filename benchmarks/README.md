# K.E.Y orchestration benchmark

This directory contains a versioned golden suite of 30 multi-step coding, research, security, operations, and agent-coordination tasks.

## What is measured

- Heuristic task pass rate: run completion plus presence of each task's required evaluation signal.
- End-to-end latency per task run.
- Estimated input/output tokens from task instructions and dependency outputs.
- Estimated cost when per-provider token pricing is configured.
- Scoped-context savings by comparing each provider's scoped dependency graph with full broadcast.

**Important:** signal matching is a lightweight regression heuristic, not a semantic correctness judge. Review sampled outputs and add human-reviewed or model-graded evaluation before treating a score as a quality guarantee. Token estimates use roughly four characters per token unless the adapter supplies usage counts.

## Run locally

From the repository root:

```sh
node benchmarks/runner.mjs --suite smoke --adapter fixture --context both
node benchmarks/runner.mjs --suite full --adapter fixture --context both
```

Fixture mode is deterministic and makes no provider calls. Its scorecard is marked **SIMULATED**; it validates the harness and CI wiring, not provider quality.

## Live K.E.Y run adapter

The live adapter creates real runs through K.E.Y's existing authenticated Runs API and uses provider connections already configured in a dedicated benchmark workspace. It never receives provider API keys directly.

Configure these environment variables in a trusted environment:

- `KEY_BENCHMARK_API_URL`: K.E.Y API origin, for example `https://key.example.com`.
- `KEY_BENCHMARK_BEARER_TOKEN`: a dedicated, least-privilege test account token. Rotate it regularly.
- `KEY_BENCHMARK_WORKSPACE_ID`: dedicated benchmark workspace UUID.
- `KEY_BENCHMARK_TARGETS_JSON`: JSON mapping provider names to existing K.E.Y connection/model targets. Example shape:

```json
{
  "gemini": { "agentId": "agent-uuid", "providerConnectionId": "connection-uuid", "modelId": "model-id" },
  "openai": { "agentId": "agent-uuid", "providerConnectionId": "connection-uuid", "modelId": "model-id" },
  "openrouter": { "agentId": "agent-uuid", "providerConnectionId": "connection-uuid", "modelId": "model-id" },
  "groq": { "agentId": "agent-uuid", "providerConnectionId": "connection-uuid", "modelId": "model-id" }
}
```

- `KEY_BENCHMARK_PRICING_JSON` (optional): provider rates in USD per million tokens, with `inputPer1M` and `outputPer1M`.
- `KEY_BENCHMARK_MAX_COST_USD` (optional): stop starting new runs after the estimated spend crosses this ceiling.
- `KEY_BENCHMARK_MAX_RUNS` (optional): hard cap from 1 to 240; default 240.
- `KEY_BENCHMARK_RUN_TIMEOUT_MS` (optional): per-run timeout; default 20 minutes.

Run:

```sh
node benchmarks/runner.mjs --suite smoke --adapter key-runs --context both
node benchmarks/runner.mjs --suite full --adapter key-runs --context both --max-runs 240
```

The live adapter creates three-step DAG runs through K.E.Y's existing run worker. Scoped mode passes only declared direct dependencies to each step; broadcast mode passes all earlier step outputs. It also supplies the other configured provider connections as ordered fallback routes and records which provider actually completed each step and how often fallback was used. This measures real task execution, context propagation, and the worker's configured fallback chain; it does not claim to measure an autonomous capability-based model-selection policy that the current Runs API does not expose.

Use a dedicated workspace with no production data. Each live benchmark creates runs and consumes provider credits. Do not put the bearer token or target JSON in source control, artifacts, logs, or PR comments.

## CI policy

- Every pull request runs the smoke suite with the fixture adapter. This is intentionally secret-free and safe for untrusted PR code.
- Manual workflow dispatch can run live smoke or full suites after secrets are configured.
- Full live runs are not automatically triggered on every PR to avoid leaking credentials or creating unbounded provider spend.
- Scorecards and raw metric summaries are uploaded as workflow artifacts; no prompt outputs or credentials are included in scorecard files.
