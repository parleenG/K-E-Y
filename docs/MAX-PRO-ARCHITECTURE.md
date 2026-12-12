# MAX product architecture

MAX is K.E.Y.'s built-in companion assistant. It is not another Orchestrator agent and it never requires users to connect a provider API key.

## Product boundary

- **MAX Free** is an always-available guide: conversational help, explanations of visible features, guided navigation, voice input/output where supported, and basic workspace status.
- **MAX Pro** adds deeper workspace intelligence: user-requested investigations, authorized background crawling, incremental indexing, token-usage reports, anomaly and failure analysis, provider-limit warnings when authoritative quota data exists, and proactive summaries.
- MAX intelligence is provided and operated by K.E.Y. It must not call the user's connected provider chat endpoints or consume the user's BYOK quota.
- Orchestrator is responsible for executing work. It automatically chooses suitable connected models and agents based on task requirements, capability, quality, context, availability, rate limits and cost. Users do not need to select a model or agent for normal execution. Manual overrides may be offered as an advanced option.

## Independent MAX subscription

MAX Pro is an optional account-level add-on, separate from the K.E.Y. workspace plan and provider integration limits. A user may have K.E.Y. Free with MAX Pro, or a paid K.E.Y. plan with MAX Free. MAX uses the same account and authentication, but a separate `max_subscriptions` entitlement. Upgrade and subscription status are managed inside MAX. The launch price is not yet approved or configured; no price is displayed and checkout remains disabled until approval, provider integration and a verified webhook lifecycle are complete. See `docs/MAX-SUBSCRIPTIONS.md`.

## MAX Pro investigation experience

A user can ask MAX for a daily, weekly, monthly or custom-period report. MAX should:
1. Acknowledge the request in its companion voice.
2. Collect only authorized workspace data through authenticated, workspace-scoped APIs.
3. Show a visible investigation timeline and current stage.
4. Navigate the visible workspace smoothly when that helps explain the investigation, without stealing focus or interrupting user work.
5. Analyze the evidence and produce a report with totals, trends, provider/model breakdowns, retries, failures, missing telemetry, known costs, and practical recommendations.
6. Explain the report conversationally, with optional speech and links to the supporting workspace sections.

The crawler and indexer are background services. Visual navigation is a presentation layer, not the data-collection mechanism. The investigation must continue safely if the user changes tabs, minimizes the browser, or keeps working.

## Reliability and privacy rules

- Read only data the signed-in user is authorized to access.
- Never inspect or transmit API keys, credentials, provider secrets, system prompts, private chat contents, or generated source code unless a separately reviewed feature explicitly requires it.
- Every finding must identify its evidence and time window.
- Distinguish provider-reported token counts from missing or partial telemetry.
- Distinguish priced usage from unpriced usage; never invent costs.
- Distinguish provider-reported quotas from estimated depletion forecasts. If a provider does not expose quota data, say it is unavailable.
- Do not claim token waste, savings, or root causes without enough event-level evidence.
- Ask before consequential actions. Recommendations may be sent to the Orchestrator for execution only after user approval.
- Never unexpectedly switch pages, erase unsaved work, submit forms, or take control of the user's keyboard.

## Current implementation boundary

The merged workspace intelligence preview is a read-only snapshot. The usage-events API now supports optional ISO-8601 `from` and `to` filters so future reports can query a precise period. MAX now supports opt-in scheduled six-hour metadata scans for MAX Pro users, with evidence-backed findings displayed inside the companion. It does not yet implement push notifications, autonomous UI tours or provider quota integrations. The managed MAX conversational adapter and API are implemented, but the reasoning service remains unavailable until a managed model and platform-owned credentials are configured. See `docs/MAX-MANAGED-INFERENCE.md`. MAX Pro subscription entitlements and an in-companion upgrade surface are implemented, but checkout remains unavailable until a billing provider is configured. Those are separate milestones and must not be represented as already available.

No MAX-specific billing price, checkout, provider spend, or production infrastructure is activated by this architecture document.
