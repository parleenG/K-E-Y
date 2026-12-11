# K.E.Y. product direction and engineering guardrails

## Product identity

K.E.Y. is a global AI multi-agent orchestration workspace. It is independent from RavenX OS and must remain a separate repository, product, architecture, and codebase.

Users connect their own AI provider accounts/credentials (BYOK), submit an objective, and rely on K.E.Y.'s orchestrator to understand the request, plan a task graph, select suitable connected agents/models, coordinate work with relevant shared context, supervise execution, recover from transient failures, verify outputs, and present completed deliverables in My Builds.

The product promise is not a provider directory or a thin chat wrapper. Its differentiators are:
- Reliable multi-agent execution with visible plans, task ownership, dependencies, and truthful run history.
- Shared, task-relevant context with token efficiency and evidence preservation.
- Capability-, quality-, latency-, availability-, and budget-aware routing across providers the user has connected.
- Safe retries and fallback with auditability; never silently switch to an unapproved credential or exceed user budgets.
- Real verification with explicit distinctions between verified, inconclusive, unavailable, and not run.
- A simple, polished workspace that makes complex orchestration understandable.

## Reference repositories (inspiration only)

Study these in the agreed order and adapt only suitable ideas:
1. FreeLLMAPI — unified provider integration patterns, routing/fallback concepts, local gateway ergonomics, provider visibility. It does not provide free API credits. K.E.Y. remains BYOK and must never pool or reuse another user's credentials.
2. OmniVoice — optional multilingual text-to-speech and spoken summaries. Review code, model-weight, dataset, and dependency licenses separately before reuse or distribution.
3. Handy — optional speech-to-text and dictation workflow, including privacy-conscious local processing as a future option. Its desktop-native architecture is not a drop-in browser feature.

Do not import entire applications, add these repositories as submodules/dependencies, copy code wholesale, or turn K.E.Y. into a wrapper around them. Concepts may be adapted after technical, license, privacy, security, and product-fit review. Prefer small, independently testable integrations.

## Product experience

The intended flow is:
Objective (typed or spoken) → understanding → plan → worker/model assignment → collaboration and relevant context handoff → execution → supervision/recovery → verification → final synthesis → My Builds.

Voice is optional and must never be required to use the product. Show the transcript for editing before submission. Spoken output is opt-in, with clear controls and no unconsented voice cloning or impersonation.

## Engineering priorities

1. Protect correctness, tenant isolation, credential security, and existing working functionality.
2. Inspect the current main branch and tests before every implementation batch.
3. Build on the existing React/Vite, Express, PostgreSQL, provider vault, persisted DAG, worker, event stream, and verification foundation; do not replace it without evidence.
4. Keep changes on feature branches and open reviewable pull requests. Do not merge to main automatically.
5. Add regression tests for each behavior change. Use GitHub Actions for CI; do not claim local execution when it did not happen.
6. Treat Supabase as production-like state. Inspect first; never run destructive SQL, reset data, alter auth/RLS, or apply migrations without a specific reviewed need and backup/rollback plan.
7. Never expose, print, commit, or transmit provider secrets. Never call a provider using a credential unless it is explicitly connected by the owning user and authorized for the task.
8. Never fabricate agent activity, provider health, token counts, verification, or completed artifacts.
9. Preserve user budgets, concurrency limits, workspace boundaries, cancellation, audit events, and data minimization.
10. Keep documentation aligned with actual implementation and clearly label current capabilities versus future plans.

## Working context

The user is studying and has limited time for terminal work. Prefer GitHub-connected inspection, isolated feature branches, commits, pull requests, and GitHub Actions. Ask the user only when a decision or credential/production action genuinely requires their input. Do not ask them to repeat established project context. Termux is available with Node.js, npm, and Git, but avoid requiring manual commands unless necessary.

## Definition of done

A change is not complete merely because code was committed. It should have focused regression tests, passing relevant CI checks, security and tenant-boundary review, updated docs, and a clear explanation of what is implemented, what remains, and what was actually verified. Keep PRs reviewable and do not merge without explicit separate approval.
