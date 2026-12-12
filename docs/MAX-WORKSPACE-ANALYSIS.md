# MAX workspace analysis

MAX can run a user-requested, read-only workspace analysis from the companion panel or chat.

## Review contents
- Refreshes the signed-in member's bounded metadata index.
- Reviews projects, workflows, tasks, agents, builds and provider metadata.
- Identifies recent failed workflows, failed build statuses, tasks with multiple attempts, and pending/active tasks with no status update for at least 24 hours.
- Combines the workspace review with the current calendar month's paginated provider usage report, including token totals, provider/model breakdown, failures, retry attempts and pricing coverage.
- Produces a project summary, evidence-based findings and a CSV export.

## Evidence and time windows
Workflow and task activity use a rolling 30-day window. Usage is explicitly month-to-date. Build failure status is the current indexed status. The index is capped at 500 records per source and the report flags when the index reaches a cap.

## Safety and limitations
The analysis is read-only. It does not access credentials, prompts, chat content or generated source; it does not execute retries, modify projects or reassign agents. It identifies operational signals, not root causes. Multiple task attempts are not automatically described as waste. Costs include only events with authoritative pricing. Provider quota is not inferred from token usage.

The current crawler is request-triggered and incremental by comparing successive snapshots; this feature does not claim a scheduled background crawler or continuous monitoring. Watchtower remains a separate seven-day operational signal review.
