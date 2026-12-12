# Shared Context and Token Efficiency

## Goal

K.E.Y. should let specialist agents build on each other's work without replaying the entire conversation or repeatedly rediscovering the same facts. The Orchestrator owns task order and permissions; the shared-context layer owns the small, evidence-linked handoff each task receives.

## What exists today

- Runs are persisted as task DAGs.
- Tasks declare dependencies. A worker only starts a task after its dependencies complete.
- The worker fetches completed dependency outputs and hands them to the next task.
- Dependency outputs are currently bounded before they reach the provider. The provider executor also enforces a hard prompt-size ceiling.
- Provider-reported input token usage is persisted when the provider returns usage data.

This is a useful foundation, but the handoff was mostly a JSON dump: it did not rank dependency material for the receiving task, remove repeated outputs, or report how much context was omitted.

## Stage 1: bounded context compiler

The context compiler runs inside the existing Node worker. It does not require a second service, a new database, an embedding API, or a new dependency.

For each task it:

1. Reads only outputs from that task's declared DAG dependencies. It does not replay the whole run transcript.
2. Scores dependency entries against the receiving task's title and instructions. A title/key match has more weight than a body-word match.
3. Removes exact duplicate outputs while preserving the source task IDs/titles.
4. Packs the most relevant entries first under a configurable estimated-token budget.
5. Marks excerpts as partial when either the database handoff or the compiler had to limit the source.
6. Returns context statistics: estimated tokens, budget, included/omitted items, and partial items.

Defaults are 6,000 estimated tokens for normal tasks and 1,500 for final verification. A task may request a different budget, clamped to 256–12,000. The estimate uses a conservative three-characters-per-token approximation; tokenization differs by provider and language. Provider-reported input usage remains the authoritative measurement and must never be replaced by this estimate.

A partial item is not a complete source. The agent is explicitly told not to treat it as complete. The full task result remains stored in the run record; this compiler only controls what is sent to the next model call.

## The longer-term shared-memory design

Stage 1 improves within-run DAG handoffs. It does not yet provide durable cross-run project memory. That is the next core capability, and it should be built on top of this compiler rather than bolted on as another transcript store.

A future project memory record should be small, structured, and traceable:

- **Claim or decision:** one fact, decision, constraint, discovery, or unresolved question.
- **Source:** run ID, task ID, artifact/file reference, and source location when available.
- **Scope:** workspace and project, with explicit access checks.
- **Status:** proposed, accepted, superseded, contradicted, or stale.
- **Authority:** user instruction, verified tool evidence, agent observation, or inference. Agent confidence alone is not proof.
- **Freshness:** created/updated time and optional expiry.
- **Visibility:** which task roles/agents may retrieve it.

A task should publish a concise handoff containing decisions, evidence, changed files/artifacts, open questions, and constraints. Other agents retrieve only the relevant records for their task. Full transcripts and large artifacts stay in storage and are fetched by reference when needed.

### Retrieval strategy

Start with PostgreSQL full-text search and exact metadata filters because K.E.Y. already uses PostgreSQL and needs workspace isolation. Add semantic retrieval only after measuring a real recall gap and selecting an embedding option that can run locally or be explicitly configured by the user. Do not make a paid embedding service a hidden prerequisite.

Retrieval must apply workspace/project authorization before ranking. A memory from another workspace must never enter a prompt. Conflicting or superseded claims should be surfaced with provenance, not silently merged into a single "truth".

### Token-efficiency strategy

- Keep stable platform instructions separate from task-specific context.
- Pass dependency outputs by relevance, not by transcript order.
- Deduplicate repeated findings and preserve their source references.
- Prefer compact structured handoffs and artifact references over copied file contents.
- Give each task an explicit context budget and reserve space for its own instructions and expected answer.
- Record actual provider input tokens, output tokens, model, and route. Compare runs at equivalent task outcomes before claiming savings.
- Do not summarize everything on every turn. Summarization itself costs tokens; consolidate at task completion and reuse the result.
- Never silently drop a dependency or imply a partial excerpt is complete.

## Open-source projects reviewed

These projects are useful references, not dependencies selected for K.E.Y.:

- [PowerContext](https://github.com/oceanbase/powercontext) — Apache-2.0 context service with shared memory, handoffs, source traceability, scope isolation, and retrieval guidance. Its published benchmarks are project-reported and combine several features; they are not a guaranteed K.E.Y. saving. Its service/runtime footprint is larger than the current Node/PostgreSQL stack.
- [Neural Context Protocol](https://github.com/kulkarni2u/neural-context-protocol) — MIT-licensed, MCP-native bounded memory bus with trust-weighted retrieval and directed handoff signals. Its repository is much smaller/less established, and its token/quality benchmarks are self-reported synthetic or mock scenarios. Treat its design as an experiment to study, not a production dependency.
- [Mem0](https://github.com/mem0ai/mem0) — Apache-2.0 memory layer with user/session/agent memory and hybrid retrieval. The repository notes that some headline benchmark improvements include proprietary hosted-platform optimizations; the open-source SDK should not be assumed to reproduce them. Its default model/embedding configuration can also introduce external inference cost.
- [Letta](https://github.com/letta-ai/letta) — Apache-2.0 stateful-agent architecture with in-context blocks and on-demand archival memory. Valuable for separating always-needed working state from searchable long-term memory, but it is an agent runtime/platform rather than a drop-in shared-memory bus for K.E.Y.'s existing DAG worker.

Ponytail is a code-simplification workflow, not a shared-memory or token-compression engine. We will use it to keep K.E.Y.'s implementation small and understandable; the projects above inform the context architecture.

## Adoption decision

Do not install a new memory server or copy a repository wholesale. K.E.Y. already has a multi-tenant PostgreSQL foundation, DAG dependencies, and provider usage accounting. The safest first move is a native context compiler and measured handoff improvements. A separate memory service is justified only if it demonstrably improves retrieval quality, isolation, or total cost enough to offset its operational complexity.

## Validation status

The compiler and regression tests have been added, but they have not been executed in this environment. Token savings are not yet claimed. The next validation step is to run the unit tests and compare actual provider-reported input tokens on matched tasks, with identical outputs and model settings.
