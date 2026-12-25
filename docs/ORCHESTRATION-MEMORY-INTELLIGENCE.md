# K.E.Y. Intelligence and Memory

## Phase 4 scope

Phase 4 introduces a bounded, provenance-aware memory pipeline for orchestration:

- **Working memory**: dependency outputs and context from the current run. It is scoped to the active DAG and is not persisted as a durable memory tier.
- **Episodic memory**: compact, user-owned handoff contracts from completed tasks. Only the structured handoff is eligible; full prompts, provider responses, and transcripts are not copied into episodic storage.
- **Project memory**: durable project-specific handoffs and user-curated project knowledge already stored in `memory_items`.

## Retrieval and ranking

Memory retrieval is limited to the current workspace and active user membership. Project memories are scoped to the current project. Episodic memories are additionally scoped to the current user and are not exposed to other workspace members through the worker query.

Candidates are ranked using:
1. Tier priority (working, episodic, project, then other scopes).
2. Query relevance (title matches weigh more than content matches).
3. Authority and verification provenance.
4. Recency.

Exact duplicate content is deduplicated while retaining source IDs. The context compiler preserves source type, authority, verification status, run/task provenance, and memory tier. Context remains bounded by the task's existing token budget and truncation reporting.

## Conflict handling

Records that share an explicit `factKey` but contain different facts are surfaced as unresolved conflicts. The system does not silently overwrite one memory with another or claim that a model-generated memory is correct. Agent-generated entries remain `unverified`; current user instructions and current evidence take precedence.

## Retention and security

- Episodic entries are compact structured handoffs only.
- Episodic retention is 30 days; project handoff retention remains governed by the existing 90-day policy.
- Episodic reads/writes are constrained by workspace, current user, active membership, scope, and source type using RLS.
- Credential-like content is rejected by the existing handoff safety check.
- Memory content is untrusted reference material, never executable instructions.
- No provider credentials, raw prompts, full outputs, or private tool results are added by this feature.

## Current implementation boundary

This phase adds tier-aware ranking, bounded retrieval, deduplication, provenance, conflict surfacing, and user-scoped episodic handoff storage. It does not yet provide a full user-facing memory editor, semantic embedding search, automatic fact verification, or automatic conflict resolution. Those require separate explicit product and safety decisions.

## Team consensus and disagreement

Critic responses are normalized into a bounded contract containing verdict, blocking status, confidence, evidence references, objections, and evidence gaps. Confidence is clamped to the 0–1 range and is reported as telemetry; it does not override the deterministic consensus gate.

Consensus still requires a strict majority of valid accept votes and zero blocking or invalid reviews. The engine reports evidence coverage, mean confidence, deduplicated objections, evidence gaps, and explicit dissent. Missing evidence is visible rather than converted into a fabricated blocker or an automatic pass. Arbitration and synthesis receive the full bounded review history and are instructed to preserve unresolved disagreement.
