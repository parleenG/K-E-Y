# K.E.Y. free-tier pre-launch and partner pitch plan

Status: **PRE-LAUNCH / DEMONSTRATION ONLY**. This plan prioritizes a working, verifiable product and partner feedback without committing to paid infrastructure.

## Strategy decision

The immediate objective is not a global paid launch. It is to make K.E.Y. reliable enough for supervised demonstrations, validate the product with prospective users and technical/business partners, and prepare a truthful pitch. Keep production architecture portable so providers can be changed without rewriting product logic.

Do not claim that a free-tier deployment is a production-grade global service. Do not collect real customer secrets, sensitive business data, or payments in a demo environment. Do not accept paid subscriptions until hosting terms, security, backups, support, billing, and operational readiness have been approved.

## Free-tier constraints and hosting decision

- **Vercel Hobby:** free but restricted to personal/non-commercial use. It is not an eligible hosting plan for a commercial K.E.Y. service, paid pilot, or revenue-generating deployment. Do not use it as a workaround for commercial hosting.
- **Supabase Free:** useful for development and controlled demos. Current published limits include a 500 MB database, 5 GB egress, 1 GB file storage, and automatic pausing after a week of low activity. It does not include automatic daily database backups. Keep the existing project and its data; do not reset or replace it to create a demo.
- **Upstash Redis Free:** useful for low-volume testing, with published limits of 250 MB and 500,000 commands/month. Confirm that the chosen Redis product supports every command and connection pattern used by the credential broker. Never relax the broker's volatile-only policy: persistence disabled, TLS/authentication where supported, and no plaintext credential storage.
- **Cloudflare Workers Free:** published limits include 100,000 requests/day and 10 ms CPU per invocation. This is not a drop-in host for the existing Express API or a long-running PostgreSQL-backed task worker. A migration would require a separate compatibility and architecture assessment; do not force-fit the current runtime.
- **Local supervised demo:** the safest immediate zero-cost option for the complete existing stack is local execution with synthetic demo accounts/data. A public static product explainer can be considered separately, provided its hosting terms allow the intended use and it does not expose private APIs or credentials.

Re-check vendor terms and quotas immediately before any deployment; free-tier policies can change. No paid purchase, upgrade, domain registration, public production deployment, or live database mutation is authorized by this plan.

## Dependency-ordered implementation roadmap

### Phase 0 — protect the baseline
- Keep migration recovery isolated until its PR is reviewed.
- Execute migrations 001–032 against a disposable PostgreSQL database, including the two historical duplicate numeric prefixes in their verified order.
- Run restricted-role, RLS, worker, and tenant-isolation integration tests; do not treat skipped tests as passed.
- Diagnose GitHub Actions runner initialization independently of application test results.
- Keep a clean branch and require review for schema/security changes.

### Phase 1 — complete a dependable local product
- Start API, frontend, PostgreSQL, Redis-compatible broker, and worker using documented commands.
- Test registration, login, session expiry, workspace creation, provider connection/disconnection, orchestration, task retries, cancellation, run history, My Builds, exports, citations, and MAX.
- Preserve plan limits exactly: Free 2 / Plus 4 / Pro 7 / Team 15 / Ultimate unlimited provider integrations.
- Keep provider keys out of browser storage, logs, database rows, analytics, and backups. Retain the volatile 24-hour sliding credential session model.
- Fix functional bugs before visual polish; remove misleading unavailable controls and never display fabricated execution, usage, or infrastructure telemetry.
- Resolve lint warnings and investigate the oversized MAX 3D bundle through lazy loading/code splitting without removing MAX functionality.
- Test narrow Android screens and desktop browsers, keyboard navigation, reduced motion, loading/error/empty states, and recovery after refresh.

### Phase 2 — demo safety and account lifecycle
- Implement email verification and password recovery only after the chosen mail delivery method, sender identity, token expiry, rate limits, and abuse handling are specified.
- Implement export/deletion with explicit retention rules and tests for related workspace artifacts, consent records, provider metadata, sessions, and legally required retention exceptions.
- Publish reviewed, versioned Terms and Privacy documents; do not use placeholder policies as approved legal text.
- Keep the existing 18+ product eligibility gate. Do not bypass age or identity controls.
- Add demo mode with synthetic data, strict resource limits, clear "demo / not for production" status, and no access to real user credentials.
- Add a documented data reset process for demo-only data that cannot touch the existing live Supabase project or real user records.

### Phase 3 — feature truth and partner readiness
- Build a capability matrix: advertised feature, UI entry point, backend endpoint/worker, tests, known limits, and demo evidence.
- Verify paid-plan enforcement and billing lifecycle in test mode only; do not charge anyone.
- Verify MAX managed inference uses server-owned credentials and fails closed when unavailable; never fall back to customer BYOK.
- Verify storage, document processing, invitations, notifications, and monitoring before describing them as available.
- Prepare a short product demo with a repeatable script and synthetic workspace.
- Prepare a technical architecture brief, security boundaries, current limitations, and a transparent roadmap.

### Phase 4 — pitch and feedback
- Create a concise 10–12 slide pitch deck only from verified product capabilities. Include problem, target users, current workflow, product demo, differentiation, architecture/trust, market hypothesis, business model hypothesis, validation plan, roadmap, team/asks, and contact.
- Do not invent market size, revenue, customers, retention, waitlist counts, partnerships, benchmarks, or traction. Label assumptions as hypotheses and unknowns as unknown.
- Prepare a 3-minute demo, 30-second introduction, one-page overview, and a feedback form.
- Seek product feedback and potential non-binding collaboration conversations with appropriate adults/mentors and organizations. Do not promise delivery dates or security/compliance certifications that have not been verified.
- As the founder is under 18, involve a parent/guardian or trusted adult mentor in formal business discussions, contracts, payment accounts, fundraising, and any legal commitments. Do not sign agreements or handle regulated financial arrangements alone.

### Phase 5 — decide whether and how to fund production
- Use partner/user feedback to identify the smallest viable commercial pilot.
- Estimate actual monthly infrastructure, email, model inference, storage, monitoring, backup, support, and compliance costs from measured usage.
- Compare commercial hosting options and terms; Vercel Hobby must not host commercial use.
- Require automated backups and a successful isolated restore drill before storing production customer data.
- Only then present a costed production plan for explicit approval. Paid services and deployment remain opt-in.

## Pitch positioning (working hypothesis, validate in interviews)

**K.E.Y. is an AI orchestration workspace that turns a goal into a coordinated, traceable workflow across specialist agents and connected model providers, then preserves the resulting work in a project workspace.**

Potential audience hypotheses:
- Small software/product teams that need repeatable multi-step AI-assisted work.
- Independent builders who use multiple model providers and want one workspace for planning, execution, and project artifacts.
- Technical teams that need visibility into task status, dependencies, outputs, and costs rather than a single opaque chat response.

These are hypotheses, not validated customer segments. Interview prospective users before claiming product-market fit.

## Non-negotiable safeguards

- Preserve all existing Supabase data and migration history.
- No production migrations, data deletion, paid purchases, plan upgrades, domain purchases, merges, or deployments without explicit approval.
- No plaintext provider secrets in the frontend, database, logs, analytics, or persistent Redis snapshots.
- Keep tenant isolation enforced server-side; test with at least two independent accounts.
- Do not market a feature until its end-to-end path is implemented and tested.
- Keep demo data synthetic and separate from real user data.
- Maintain a written list of known limitations and disclose it in every partner demo.

## Evidence and vendor references

Vendor limits and terms are time-sensitive; re-check them before deployment:
- Vercel Hobby plan and non-commercial restriction: https://vercel.com/docs/plans/hobby
- Vercel fair-use/commercial usage: https://vercel.com/docs/limits/fair-use-guidelines
- Supabase Free plan and quotas: https://supabase.com/pricing
- Supabase free-project pausing: https://supabase.com/docs/guides/platform/free-project-pausing
- Supabase backup guidance: https://supabase.com/docs/guides/platform/backups
- Upstash Redis pricing/limits: https://upstash.com/pricing/redis
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
