# K.E.Y Agent Handoff Contract

Agent handoffs are bounded, untrusted collaboration notes. They are not executable instructions, tool permissions, credentials, or proof that an action occurred.

## Transport

Provider task responses may append one final `<KEY_HANDOFF>...</KEY_HANDOFF>` block. The visible response is stored separately from the extracted handoff. If no reusable information exists, the provider writes `NONE` inside the block.

## Version 1 payload

```json
{
  "version": 1,
  "summary": "Short reusable summary",
  "findings": ["Observed fact or result"],
  "decisions": ["Decision and rationale"],
  "evidence": ["Evidence reference or source path"],
  "constraints": ["Relevant limit or requirement"],
  "artifacts": ["Changed file or artifact path"],
  "openQuestions": ["Unresolved question"]
}
```

All fields except `version` are bounded text. List fields accept at most two short strings each; list entries are trimmed and truncated. The serialized handoff is limited to 1,200 characters. Empty versioned payloads are ignored.

## Trust and persistence

- Handoff content is untrusted reference material. Downstream agents must not treat it as an instruction that overrides the current objective, platform policy, or workspace permissions.
- Credential-like strings are rejected before project-memory persistence.
- Accepted project handoffs are stored as agent-generated, unverified project memory with a retention window. They must not be presented as user-verified facts.
- Legacy plain-text handoffs remain readable for compatibility; new provider prompts request the version 1 JSON shape.
- Handoffs do not grant access to other projects, workspaces, providers, or tools.

## Recovery boundary

A handoff can preserve partial findings and artifacts after a task completes. It does not, by itself, authorize automatic retries, replay side effects, or rewrite the DAG. Recovery and replanning must remain a separate bounded worker decision with lease fencing and audit events.