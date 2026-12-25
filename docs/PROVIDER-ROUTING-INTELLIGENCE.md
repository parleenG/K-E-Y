# Provider Routing Intelligence

## Current implementation

K.E.Y uses two coordinated routing layers.

- The Orchestrator currently selects the initial planner provider/model from connected workspace providers using `frontend/src/lib/provider-routing.js`. The selected server-vault connection and model are persisted with the run; the browser no longer decomposes non-trivial objectives into the executable DAG.
- The backend worker selects specialist agents for generated DAG tasks using workspace/project-scoped agent capability tags. It prefers the strongest capability match, uses that agent's configured provider/model, and derives up to three distinct fallback connections from other matching specialists. If no specialist matches, it safely uses the selected planner connection/model.
- When a task requests a compound team, the worker builds the team from configured planner, executor, critic, synthesizer and arbiter agent roles. If the required roles are unavailable, it falls back to a specialist task rather than inventing team members.

The existing BYOK eligibility boundary remains authoritative: every selected connection must belong to the active workspace and be marked connected. The provider executor still validates access through the server-side credential broker before making a call. Disabled, disconnected or excluded providers are not used.

## Signals used

- **Task capability match:** required capabilities are matched against model capabilities.
- **Routing strategy and model tier:** cost, balanced and quality strategies retain their intended preferences.
- **Known model pricing:** explicit zero pricing is distinct from missing pricing. Unknown rates receive no free-model bonus.
- **Observed reliability:** recent completed and failed task outcomes are summarized per provider from persisted run history.
- **Observed latency:** average latency is calculated only from task results that reported a positive latency.
- **Recent rate limits:** a provider with a persisted `PROVIDER_RATE_LIMITED` task failure is temporarily excluded for a 60-second cooldown.

The telemetry helper considers up to the 12 most recent completed/failed task observations per provider by default. The route reason can disclose the observed success rate and average latency used for the selected provider.

## Truthfulness and limitations

This is **history-based routing intelligence**, not a live provider monitoring service. K.E.Y. does not send synthetic health-check traffic, does not claim live quota visibility, and does not infer provider health when there are no observations. A newly connected provider remains eligible with neutral telemetry until real tasks provide evidence.

Rate-limit cooldown is a client-side routing hint derived from persisted task results; it is not a provider-wide quota oracle and does not replace provider-side 429 handling or worker retry scheduling. A later successful task can provide new evidence that changes the ranking.

The current product does not yet expose a user-defined per-run monetary budget or reliable live quota data. Therefore, this version does not claim hard budget enforcement. Unknown prices remain unknown in cost reporting and are not treated as free. Backend specialist ranking is capability-first, then uses up to 12 recent successful/failed observations per provider/model for reliability and latency, and verified versioned prices for the cost strategy. Quality strategy weights observed success. Rate-limited routes enter a short cooldown. The frontend routing utility remains responsible for initial planner-model selection.

## Next engineering stages

1. Add server-owned provider health/latency observations with workspace-scoped retention and access controls.
2. Add provider-specific rate-limit metadata only where the provider returns trustworthy reset/retry information.
3. Introduce explicit user budget controls and conservative preflight cost estimates before enforcing budget-aware routing.
4. Add safe cross-provider fallback with task idempotency, audit history, connected-only eligibility and clear model attribution.
5. Keep deterministic tests for cooldown expiry, stale telemetry, concurrent runs, provider outages and budget boundaries.

No live provider credentials or paid provider calls are used by the automated tests.
