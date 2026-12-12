# MAX workspace intelligence preview

This preview performs a sequential, read-only review of the signed-in user's first workspace using existing authenticated K.E.Y. APIs.

## Data sources
- /api/v1/auth/me — signed-in identity and workspace selection.
- /api/v1/providers — provider display metadata and connection state only.
- /api/v1/workspace/agents — agent names, roles, model IDs, capabilities and status; configuration/system prompts are excluded.
- /api/v1/runs — workflow identifiers, status and timestamps; objectives and task instructions are excluded.
- /api/v1/builds — build title, status, version and timestamps; generated source files are excluded.
- /api/v1/workspace/projects and /api/v1/chat-sessions — project metadata and session counts; chat contents/titles are excluded.
- /api/v1/usage-events — aggregate usage/pricing coverage; provider prompts and outputs are not fetched.

The browser sends the existing session cookie with each request. Workspace IDs are obtained from the authenticated /auth/me response, validated as UUIDs and passed only to existing workspace-scoped APIs. No provider credentials are read or transmitted.

## Report outputs
- A timestamped JSON snapshot.
- A flattened CSV export.
- Explicit known-estimated-cost coverage, including priced and unpriced usage events.

## Product and billing status
This is an early preview of the data collection/reporting foundation. It is not yet a paid MAX Pro feature. The proposed $1.99/month price is not activated or enforced. No checkout, subscription entitlement or billing mutation is implemented.

## Limits
The scan is a sequential API-backed snapshot, not an autonomous AI analyst. It does not click through the UI, start workflows, modify settings, connect providers, or inspect secrets. The report is deterministic and only includes allowlisted metadata and aggregates.


## BYOK AI analysis preview
After the deterministic scan, a user may explicitly choose one of their connected providers and a model, then request AI-generated findings and recommendations. MAX discovers model IDs through the authenticated provider model endpoint and submits the analysis through the existing authenticated provider chat endpoint.

The model receives only compact aggregates: provider states, agent role/capability counts, workflow/build status counts, usage coverage and known estimated cost. It does not receive workspace/project names, agent names or prompts, workflow objectives, build titles/source, chat contents, provider credentials, or raw usage events.

The response is parsed and schema-validated before display. Invalid or incomplete model output is rejected rather than represented as verified fact. Findings include evidence text and caveats. The model can still make mistakes; recommendations should be checked against the source workspace.

**Provider billing notice:** The selected provider may charge for the model request under the user's own provider account. The existing provider chat endpoint does not currently write this MAX analysis request into K.E.Y.'s run-based usage ledger, so MAX displays provider-reported token counts where available and does not claim a K.E.Y. cost estimate for the analysis request.

This is a preview and is not yet gated by a MAX Pro entitlement. No billing or checkout is activated.
