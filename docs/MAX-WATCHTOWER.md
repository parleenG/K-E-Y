# MAX Watchtower

MAX Watchtower is a read-only, seven-day workspace review built on authenticated K.E.Y. APIs.

## Signals
- Provider rate-limit signals are counted only when a usage-ledger event records HTTP 429 or an explicit rate-limit error code.
- Failed workflows are identified from indexed run statuses.
- Agent activity is estimated only from assigned-task timestamps in the bounded metadata index. No recent activity is an informational signal, not proof of an unhealthy agent.
- Provider quota and reset values remain unavailable unless a provider integration explicitly exposes authoritative values. Token consumption is never converted into a remaining-quota estimate.

## Data boundaries
Watchtower uses the member-scoped MAX workspace index and the authenticated usage-events endpoint. It does not read provider credentials, prompts, task instructions, chat contents, or generated source. It does not make provider API calls, change settings, retry workflows, or reassign agents.

## Limitations
The workspace index is bounded to the latest 500 records per source. The usage review reads at most 100 recent events. Findings are therefore a recent operational signal, not a complete lifetime audit. MAX can recommend investigation; the Orchestrator remains responsible for execution.
