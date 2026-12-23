# Compound Agent Teams in K.E.Y

## Purpose

An `agent_team` is a compound task type executed by the existing K.E.Y Runs/DAG worker. It is not a replacement orchestration engine. The parent task remains one DAG node; downstream dependencies receive the final synthesized result.

## Lifecycle

1. **Planner** creates an execution plan, assumptions, validation criteria and risks.
2. **Executor** produces the initial work product.
3. **Critics** independently review the work in parallel. Each returns structured JSON:
   `{"verdict":"accept|revise","blocking":true,"objections":[],"evidenceGaps":[]}`.
4. **Revision** is requested when consensus is unresolved, for at most two rounds.
5. **Arbiter** runs only if consensus remains unresolved after the configured review rounds. Its rationale and remaining dissent are preserved.
6. **Synthesizer** produces the final user-facing result.

## Consensus rule

Consensus is reached only when a strict majority of valid reviews vote `accept` and no review is blocking. A malformed or unstructured critic response fails closed as a blocking review. Confidence scores are not averaged and do not establish correctness.

## Task input

The authenticated Runs API accepts the team configuration inside a task's `input` object. Provider connection IDs must belong to the same workspace and be connected before the run is queued.

```json
{
  "taskType": "agent_team",
  "agentTeam": {
    "planner": { "providerConnectionId": "<workspace-provider-uuid>", "modelId": "model-id" },
    "executor": { "providerConnectionId": "<workspace-provider-uuid>", "modelId": "model-id" },
    "critics": [
      { "providerConnectionId": "<workspace-provider-uuid>", "modelId": "model-id" },
      { "providerConnectionId": "<workspace-provider-uuid>", "modelId": "model-id" }
    ],
    "synthesizer": { "providerConnectionId": "<workspace-provider-uuid>", "modelId": "model-id" },
    "arbiter": { "providerConnectionId": "<workspace-provider-uuid>", "modelId": "model-id" },
    "maxRounds": 1,
    "sharedContext": "Optional bounded project context"
  }
}
```

The Agent Teams sidebar page builds this payload and submits one compound task to `POST /api/v1/runs`.

## Resource and security boundaries

- 1–3 critics, 0–2 revision rounds, at most 16 provider calls per compound task; task instructions are limited to 8 KB.
- Role instructions are limited to 4,000 characters; shared context is limited to 16 KB; team configuration is limited to 24 KB.
- The executor validates every provider connection against the workspace and obtains credentials through the existing server-side credential broker for each call.
- No plaintext provider credentials are accepted in the request or stored in run input.
- Each provider call is written to the existing usage ledger. `call_index` distinguishes team member calls; `route_index` continues to represent fallback route position (0–3).
- Progress events contain role/stage metadata only, not prompts, outputs or credentials.
- The team shares bounded task context, relevance-ranked dependency outputs, relevant project memories and the selected agent's active Agent Skill context. The existing workspace-scoped project-memory table is reused; there is no separate per-team memory database.
- A safe final handoff from the Synthesizer is stored as an agent-generated, unverified project-memory item with run/task provenance and a 90-day retention period. Users can review, edit or delete it in Shared Project Memory; editing preserves its agent-generated/unverified provenance until explicitly verified by a future review workflow.
- Existing non-team DAG tasks retain their current behavior and use `call_index = 0`.

## Operational notes

The parent task's final result includes the synthesized text and a bounded audit summary containing consensus, review rounds, arbitration use and provider/model call metadata. Downstream DAG tasks should consume the parent result rather than the internal review conversation.

## Shared context layers

| Diagram layer | K.E.Y implementation | Lifecycle |
|---|---|---|
| Working Memory | Completed DAG dependency outputs, compiled and relevance-ranked per task | Run-scoped; bounded by a token budget |
| Episodic Memory | Existing workspace-scoped `memory_items` project records and safe agent handoffs | Project-scoped; agent handoffs expire after 90 days |
| Skill Registry | Saved workspace Agent Skills attached through `agent_skill_assignments` | Workspace-scoped; assignment and uninstall rules remain authoritative |

The compound node reuses these existing K.E.Y systems. It does not create a second memory database or copy provider credentials into context.
