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
