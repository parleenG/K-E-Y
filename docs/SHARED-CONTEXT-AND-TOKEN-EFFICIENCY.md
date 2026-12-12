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

Defaults are 6,000 estimated tokens for normal tasks and 1,500 for final verification. A task may request a different shared-context budget using maxSharedContextTokens (the older maxContextTokens input remains accepted), clamped to 256–12,000. This budget covers dependency outputs and retrieved project memories—not the full provider request, task instructions, or stable system prompt. The estimate uses a conservative three-characters-per-token approximation; tokenization differs by provider and language. Provider-reported input usage remains the authoritative measurement and must never be replaced by this estimate.

A partial item is not a complete source. The agent is explicitly told not to treat it as complete. The full task result remains stored in the run record; this compiler only controls what is sent to the next model call.

## Stage 2: durable project memory connected to agents

K.E.Y. already had a tenant-scoped memory_items table and project-memory API for user-saved decisions/discoveries. This stage connects that existing store to the worker instead of creating a parallel memory database.

- Before a task runs, the worker retrieves up to 12 matching project memories using PostgreSQL full-text search over the memory content and title.
- Retrieval is limited to the run's project and workspace, checks active membership through RLS, and excludes expired or inactive entries.
- Retrieved memories enter the same relevance-ranked context compiler as DAG dependency outputs, so one budget covers both sources.
- User-created project decisions are labelled user-curated. Automatically generated handoffs are labelled agent-generated and unverified.
- The worker asks each model for one compact KEY_HANDOFF block (maximum 1,200 characters). The parser removes that block from the visible task output and stores it separately as a project memory.
- Handoffs containing common credential/private-key patterns are rejected. Agent handoffs expire after 90 days and exact duplicate notes are not stored again.
- Worker access is restricted to project-scope SELECT and agent_handoff INSERT through a new RLS policy. The existing API role and user-facing project-memory endpoints remain separate.
- Editing a project memory preserves its source/provenance metadata.

This gives agents a durable, searchable project memory across runs without replaying entire transcripts or adding another inference call just to summarize completed work. The handoff block does consume some output tokens, so net savings must be measured across the entire multi-task run; it is not assumed to be free.

### Trust and memory lifecycle

Agent handoffs are observations, not verified facts. They carry the source run/task, provider/model, authority, and verification status. The prompt tells agents to prefer current user instructions and current evidence over historical memory. Users can review, edit, or delete entries through the existing project-memory API. Editing does not silently mark an agent observation as verified.

### Retrieval strategy

Project memory retrieval currently uses PostgreSQL full-text search with exact project/workspace filters. It does not use embeddings or an external vector service. Add semantic retrieval only after measuring a real recall gap and selecting an option that can run locally or be explicitly configured by the user. Do not make a paid embedding service a hidden prerequisite.

Retrieval applies workspace/project authorization before ranking. A memory from another workspace must never enter a prompt. Conflicting or superseded claims should be surfaced with provenance, not silently merged into a single "truth".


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
- Benchmark the whole run, not just one prompt: include the handoff-generation output tokens and all later input-token reductions. Compare equivalent task graphs, model routes, and deliverable quality.
- Do not summarize everything on every turn. Summarization itself costs tokens; consolidate at task completion and reuse the result.
- Never silently drop a dependency or imply a partial excerpt is complete.

## Whole-run token benchmark

The usage API now aggregates provider-reported input and output tokens by run, including every recorded attempt and fallback route. The Usage & Cost Intelligence workspace can compare two runs only when both have complete provider usage records. Handoff-generation output is included automatically because it is part of the provider's reported output tokens.

A comparison is a measurement, not proof of savings or quality. Before interpreting a lower token count, manually confirm that both runs use:

- The same objective and project snapshot.
- Equivalent task graphs, dependencies, and acceptance criteria.
- The same provider/model routing and comparable generation settings.
- Equivalent completed deliverables and verification outcomes.

The comparison is withheld when any provider attempt has missing or partial usage, or an unresolved outcome. Failed attempts with fully reported usage remain included because they consumed tokens. A run with incomplete telemetry must not be treated as a cheaper run.

For a valid benchmark, compare multiple matched pairs and report input tokens, output tokens, total tokens, count of tasks with recorded provider calls, provider-call count, model routes, and output-quality/verification results. Report median and range across pairs; do not publish a savings percentage from a single unmatched run. The UI withholds the numeric comparison when provider/model route sets or task counts differ. Matching these coarse attributes still does not prove the task graphs are equivalent; reviewers must inspect the objectives, dependencies, acceptance criteria, and deliverables. This first implementation supplies run-level actual usage and a guarded two-run comparison; it does not yet automate task-graph equivalence or quality scoring.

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

The compiler, project-memory bridge, and regression tests have been added, but they have not been executed in this environment. Token savings are not yet claimed; provider-reported usage must be compared across matched runs before quantifying any improvement. The next validation step is to run the unit tests and compare actual provider-reported input tokens on matched tasks, with identical outputs and model settings.
