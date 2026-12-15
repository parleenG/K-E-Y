# MAX background monitoring

## Behavior

MAX Pro users can explicitly enable or pause automatic monitoring from MAX Settings. Each enabled workspace is scheduled for a metadata-only review every six hours. The worker polls a database-backed queue, leases due jobs with `FOR UPDATE SKIP LOCKED`, checks that MAX Pro is still active, refreshes the same bounded workspace index used by manual MAX indexing, and records a compact findings report.

The first implementation reports only observed signals:
- Workflow records with a failed status in the rolling seven-day window.
- Pending or active tasks with no status update for at least 24 hours.
- Build artifacts with a recorded failed status, if such a status exists in the data.
- Failed provider calls and explicit HTTP 429 / provider rate-limit records in the last seven days.

It does not infer provider quota balances, reset times, root causes, cost savings, or synthetic activity. A lack of findings means no matching evidence was present in the sampled data; it is not a guarantee that the workspace is healthy.

## Data boundaries

The index continues to exclude prompts, objectives, task instructions, chat titles or contents, credentials, and generated source files. The provider usage query reads only event ID, provider/model identifiers, outcome, HTTP status, allowlisted error code and timestamp. The persisted report contains aggregate counts and a bounded list of evidence IDs.

The worker's global queue policy exposes only scheduling metadata in `max_monitoring_jobs`. Before reading workspace records, it opens a user/workspace-scoped transaction and relies on RLS. Additional worker grants are SELECT-only for project, agent, build, chat-reference and run-event metadata; it can write only the existing member-scoped MAX index and its own queue lease/report fields.

## Controls and reliability

- Monitoring is opt-in; disabling it clears any active lease and prevents future claims.
- Jobs use a 10-minute lease with a unique lease token, so stale workers cannot overwrite a newer lease.
- A failed scan records a sanitized error code and retries after 15 minutes.
- The worker disables a job when its account no longer has an active MAX Pro entitlement.
- The default interval is six hours and is bounded between one and 24 hours in the database.
- The worker runs alongside the existing task worker and shuts down with it.

## Not included

This milestone does not send email, mobile push, or external notifications. Findings are stored and shown when the user opens MAX. It does not call a managed LLM or user's BYOK provider; it is a deterministic evidence monitor. A separate managed MAX inference service still requires an approved provider/model, platform-owned credentials and cost controls.


## In-app alert preferences and acknowledgement

MAX Pro users can mute or enable in-app alert visibility independently of scheduled monitoring. Muting does not stop the worker or delete findings. The latest monitoring report is considered new when its persisted SHA-256 hash differs from the hash the member acknowledged. Acknowledgement requests must include the exact hash displayed to the member; if a newer report was written in the meantime, the API returns a conflict and requires the latest report to be reviewed. This prevents a race from silently acknowledging unseen findings.

No email, mobile push, browser push, or external notification provider is configured by this feature. The preference controls the in-app report indicator only.
