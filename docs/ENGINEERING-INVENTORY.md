> Product decision update (2026-12-15): K.E.Y. is free for everyone. Paid tiers, checkout, payment collection, MAX Pro and provider-count quotas are removed from the active product scope. All supported provider connections are available without plan quotas. Keep abuse-prevention throttles and BYOK security. MAX is free but depends on configured platform-owned inference. Historical migrations/data are retained; no production database changes are authorized.

# K.E.Y. Engineering Inventory

Audit snapshot: 2026-12-15, branch `feat/key-ui-ux-polish`.

## Repository and architecture

- npm workspaces: React 19/Vite frontend, Express 4 API, PostgreSQL persistence, and a separate Node worker. Optional Python sidecars provide local Whisper transcription and OmniVoice speech output.
- The application uses PostgreSQL row-level security plus request-scoped user/workspace transactions. Migrations are versioned and run under an advisory lock. Provider credentials are held only in volatile API-process memory, not Redis or the database.
- Run/task DAGs, worker leases, retry scheduling, run events, cancellation, output verification, build artifacts, chat-session metadata, provider usage, scoped project memory, and provider pricing have backend routes or worker implementations.
- Frontend state is React state. Signed-out workspace state and some session/run metadata remain in localStorage; signed-in workspace resources hydrate from the API. Authentication uses HttpOnly session cookies.
- CI/deployment manifests were not found in the repository inventory. No live database, provider, billing, email, or production deployment configuration was verified during this audit.

## Product inventory

| Area | Implemented in repository | Incomplete or unverified |
| --- | --- | --- |
| Workspace shell | Navigation, responsive mobile drawer, projects, agents, project memory, run history, builds, usage, settings, legal and account views | Real-browser mobile/keyboard QA not run in this environment |
| Identity and tenancy | Password auth, HttpOnly sessions, workspace membership, request context, PostgreSQL RLS, account export/deletion routes | Email delivery and live database behavior depend on configured infrastructure; live migration not verified |
| Provider connections | Supported provider adapters, credential validation and model discovery, expiring broker sessions, renewal and deletion; model availability and custom IDs feed agent assignment preferences | Model preference changes are currently browser-local; live provider calls require user-owned credentials and configured network services |
| Orchestration | Persisted DAG runs, task workers, bounded concurrency/budgets, retries, cancellation, SSE run events, final synthesis and explicit verification states. Chat now restores recent persisted activity, shows task IDs/timestamps/dependencies, and supports bounded text context attachments and drag-drop. | Requires configured PostgreSQL, in-process worker configuration, and provider credentials for end-to-end operation. Pause and approval flows are not implemented and are not exposed as controls. PDF/document extraction is not implemented. |
| MAX | MAX-related 3D character/animation/status components exist; orchestration can call configured models and the workspace has optional voice functionality | No MAX chat surface was found using the character components, and no separately verified MAX chat backend, token streaming conversation API, persistent message store, file/document pipeline, or registered user-approved tool execution system was found. Chat session records are metadata associated with runs; signed-out history is browser-local. |
| Memory/context | Project-scoped persisted memory with CRUD, relevance selection, bounded task context, retention fields | No general conversation memory system or document retrieval/indexing pipeline found |
| My Builds | Versioned workspace artifacts, source files, archive/restore, bounded HTML preview and ZIP export | External object storage and production-scale artifact operations are not configured |
| Billing | Free-access information page; no checkout or payment API is mounted | Payment collection and subscription workflows are intentionally out of scope |
| Workspace invitations | UI requests invitation endpoints | No invitation router or email delivery integration was found in the mounted API |
| Observability | Request IDs, structured safe API errors, health checks, usage ledger, worker event states | No production metrics endpoint, centralized logs, alerting, or deployment health monitoring found |
| Uploads | Objective attachment inputs exist in the frontend path | No general secure upload/storage/document extraction pipeline found |

## Frontend redesign inventory — Quiet Precision

Design direction inspected on 2026-12-14. Reference review focused on Linear's dense project/work navigation and readable work surfaces, shadcn's composable sidebar and application blocks, Raycast's keyboard-forward interactions, and ChatGPT's focused conversation/composer layout. K.E.Y. will use those interaction patterns selectively with the specified warm canvas, stone sidebar, mineral green, steel-blue orchestration, and semantic status colors. No 3D environment or decorative dashboard data will be introduced.

### Typography decision

- Interface: `Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`. The existing repository has no local font binaries and no need for runtime font services. Inter's compact, even texture suits navigation, forms, and dense workspace data; platform UI fonts provide local fallback without network dependency or font-loading layout shifts.
- Technical metadata: `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace` for IDs, model identifiers, timestamps where precision matters, and code. This stays within local/system fonts and is visually distinct from prose.
- Hierarchy: responsive page-title, section-title, body, supporting, control, and metadata tokens will define weight, size, line-height, and tracking. Typography distinction will come from hierarchy and measure rather than a decorative display face.
- Limitation: exact glyph metrics vary by platform because the repository contains no licensed font assets. Browser typography must be checked at mobile and desktop widths.

### Page and shared-surface inventory

The frontend is a single React shell in `frontend/src/App.jsx` with state-selected workspace sections, not a URL router. `LandingPage.jsx` is not mounted; actual sign-in and onboarding actions live in `AuthAccountModal`. The prior global timer/click gate hid the actual workspace and has been removed. Major shell sections:

| Surface | Current implementation | Redesign scope / current known gap |
| --- | --- | --- |
| Authentication and onboarding | `AuthAccountModal`; no landing route is mounted | Preserve real auth and legal gates; don't present the old splash as onboarding. |
| Orchestrator / Orchestration Chat | `OrchestratorWorkspace` in `App.jsx`, `orchestrator-polish.css` | Real persisted run/task/event state; retain cancellation/retry and attachments; expose only backend-supported actions. |
| My Builds | `MyBuildsWorkspace` in `App.jsx`, `my-builds-polish.css` | Preview/code/files/version workflows; retain safe preview and export behavior. |
| Tasks and topology | `TasksAndTopologyWorkspace` in `App.jsx` | Task assignments, dependencies and inspect drawer; no invented tasks. |
| Agents | `AgentsManagementWorkspace` in `App.jsx` | Persisted agent configuration and semantic topology colors. |
| Providers and models | `ProvidersAndIntegrationsStudio` in `App.jsx`; `ProvidersPage.jsx` is also present | Existing provider workflow lives in App; inspect whether standalone component is reachable before changing it. |
| Help Center | `HelpCenter.jsx`, `help-center.css` | Search, topic navigation, honest architecture guidance, responsive article layout. |
| Shared/project memory | `MemoryContextWorkspace` in `App.jsx` | Persisted CRUD and project context selection. |
| Chat history and execution history | `SessionsAndHistoryWorkspace` in `App.jsx` | Conversation/run navigation and archive/delete behavior. |
| Usage and cost | `UsageCostWorkspace` in `App.jsx` | Real usage ledger and run data; do not add chart placeholders. |
| Plans and billing | `BillingAndPlansWorkspace` in `App.jsx` | Billing backend is not mounted; maintain honest unavailable states. |
| SRE and telemetry | `SREObservabilityWorkspace` in `App.jsx` | No metrics endpoint is mounted; the page reports telemetry unavailable and shows only actual API reachability and provider status. |
| Projects | `ProjectsWorkspace` in `App.jsx` | Persistent project create/edit/select flow. |
| Legal and privacy | `LegalAndComplianceWorkspace` in `App.jsx` | Consent controls persist before changing their displayed state; policy content uses a responsive master-detail layout. Legal text and consent operations still depend on the mounted API and browser-local preference behavior when signed out. |
| Settings | `SettingsWorkspace` in `App.jsx` | Concurrency, account, provider vault and persisted preference controls. |
| MAX | No MAX conversation page or assistant workflow found; only character/status/voice components exist | No real MAX UI is available to redesign. Do not create a mock UI or imply the missing conversation/backend is operational. MAX backend remains deferred until this frontend mission is complete. |
| Shared dialogs/drawers | Provider vault, command palette, auth/account, task inspector, mobile navigation, cookie notice and toast surfaces | Standardize focus, sizing, close behavior, reduced motion, touch targets and mobile sheet behavior while preserving actions. |

### Frontend redesign issue ledger

| ID | Root cause / affected area | Planned correction | Verification | Status |
| --- | --- | --- | --- | --- |
| DES-01 | Shared and standalone styles use unrelated slate/blue, dark provider-card, and bespoke help colors. | Centralize Quiet Precision color, typography, radius, spacing, focus, and motion tokens, then migrate surfaces by feature without changing semantic states. | Full frontend suite: 96 passed; Tailwind compile passed. | In progress: shared tokens, responsive shell, dialogs, orchestration, agents, integrations, Help Center overrides, legal/privacy, and major status colors migrated; remaining workspace/detail surfaces and color drift need review. |
| DES-02 | All app views share a large un-routed `App.jsx`; page navigation, dialogs and drawers need explicit inventory and interaction review. | Redesign the shell and each section against the page inventory above; preserve all existing callbacks and contracts. | Full frontend suite: 96 passed; lint: 0 errors, 32 warnings; browser QA not run. | In progress: grouped navigation, warm shell, active project header, keyboard-operable task rows/inspector, divider-led history/projects/memory, honest settings/telemetry states, consent persistence states, mobile usage/detail states applied; pages and overlays remain. |
| DES-03 | Landing splash auto-transitioned after three seconds or any global interaction, while its CTA hid only the child and could leave a blank parent gate. | Remove the false startup gate; open the real workspace directly and preserve authentication as an explicit modal flow. | Source-contract test and full frontend suite. | Resolved for app startup; `LandingPage.jsx` is unmounted and no longer gates the app. |
| DES-04 | No browser executable or Playwright package is available in this environment. | Seek browser tooling already present before adding dependencies; report any remaining browser QA blocker. | No browser QA claim until real execution. | Open; Playwright screenshots and desktop/mobile interaction QA remain blocked. |
| DES-05 | Project, agent, and memory creation cleared form state and/or reported success before async persistence completed. | Wait for the existing save callback, retain drafts on failure, and only clear after success. | Focused workspace-management tests cover agent/project/memory draft and success ordering. | Resolved |
| DES-06 | Billing endpoints may be absent, but the workspace swallowed request failures and displayed a blank plan area. | Show explicit loading, empty, server-unavailable, and mutation failure feedback using the actual API response. | Focused billing workspace tests added; no live billing integration is configured. | Resolved for honest UI states; billing operations remain infrastructure-blocked |
| DES-07 | History, project, and memory collections repeated floating cards, while telemetry could print missing API quota fields as `undefined`. | Use divider-led lists, restrained active-project selection, labelled history deletion, and require both quota values before displaying a quota. | Focused regressions pass; full frontend suite: 90 passed. | Resolved for these surfaces; broader page visual review remains open |
| DES-08 | Settings showed workspace invitation controls although no invitation router is mounted, and swallowed the initial request failure. | Probe the existing endpoint before showing the form; display a clear unavailable state and catch/report submission failures. | Focused settings/SRE tests: 3 passed; backend route search confirms the missing router. | Frontend state resolved; backend invitation and email integration remain unavailable |
| DES-09 | Browser theme color and mobile safe-area layout still reflected the previous dark shell and omitted notch/home-indicator space. | Set browser theme to Warm Canvas, enable `viewport-fit=cover`, and reserve safe areas in the header, navigation drawer, and mobile content. | Tailwind compile passed; browser viewport verification remains blocked by missing Playwright/Chromium. | Implemented; visual browser verification open |
| DES-10 | Consent controls optimistically changed visible state before server persistence; failed legal requests were partly silent. Billing checkout/refund success paths could also return without an actionable result. | Update consent state only after successful save, expose button pressed state, simplify the policy master-detail, and report invalid checkout/refund responses. | Focused legal and billing tests: 4 passed. | Resolved for these frontend paths; billing/legal live service behavior remains unverified |
| DES-11 | Usage telemetry used 11-column and 6-column tables at all viewport widths, forcing mobile users to pan horizontally to inspect records. | Keep dense tables at desktop widths and provide mobile detail summaries/disclosures for provider attempts and task usage; guard partial token records. | Focused usage tests: 4 passed; mobile browser validation remains unavailable. | Implemented; browser verification open |
| DES-12 | “Topology Graph” showed independent task cards without visual dependency relationships, which overstated the visualization. | Rename it to Task Map and list actual prerequisite IDs from persisted task dependencies; retain the detail inspector and keyboard controls. | Focused orchestration tests: 7 passed; API event/task suites cover persisted dependency fields. | Implemented; live run and browser validation remain infrastructure/tooling dependent |
| DES-13 | The account modal exposed email OTP, password reset, and 2FA forms for unmounted routes, used a weaker password minimum than the backend, and treated a failed logout as success. | Keep only implemented password login/registration, state unavailable auth methods plainly, match the 12-character minimum, validate returned user profiles, and retain the signed-in state if logout fails. | Focused auth contract tests: 3 passed; backend route search and response inspection confirmed the supported auth contract. | Implemented; live sign-in/browser workflow remains unverified |
| DES-14 | Shared modal surfaces had ARIA dialog roles but did not consistently move keyboard focus inside, contain Tab navigation, close on Escape, or restore focus. A light dialog override also left white labels on light surfaces. | Add one shared native focus/Escape handler to provider vault, command palette, account, and task detail; use dynamic viewport heights and correct dialog contrast. | Focused app-shell tests: 6 passed; lint: 0 errors, 32 warnings. | Implemented; screen-reader/browser interaction remains unverified |
| DES-15 | The fixed privacy notice and toast both occupied the bottom edge on mobile; toast styling ignored success/error meaning and had no live-region role. | Rebuild the notice as a light semantic region with touch-sized actions, give alerts assertive/status semantics and error/success colors, and offset notifications above the notice and safe area. | Focused app-shell tests: 6 passed; visual viewport verification remains open. | Implemented; browser verification open |
| DES-16 | Account text inputs were visually captioned but not associated with their labels, and terms acceptance placed a button inside a label. | Associate inputs through wrapping labels, give the legal checkbox an explicit accessible name/description, and keep the navigation button outside a label. | Focused auth contract tests: 3 passed. | Implemented; browser/screen-reader validation open |
| DES-17 | Small phone headers competed for one row of space, icon-only controls fell below a comfortable touch target, and dialog label colors inherited pale legacy slate values on light surfaces. | Hide redundant section chrome at narrow widths, set a compact project control and 44px icon controls, and map dialog text levels to readable ink/muted tokens. | Focused shell tests pass; lint has 0 errors and 32 warnings. | Implemented; real-device contrast/touch QA remains open |
| DES-18 | The command palette advertised page, project, and action search but only filtered pages; project entries remained unchanged. | Filter page and project results together, search the two available actions, and show a useful empty result. | Focused shell tests: 6 passed. | Implemented; keyboard/browser workflow remains open |
| DES-19 | Provider model controls implied that model catalogues and routing preferences were server-managed, and unconnected templates could create selectable local provider entries with no verified connection. | Distinguish suggested models from discovered connected models, prevent unconnected provider/model preference mutations, label enabled/custom models as browser-local agent assignment preferences, and reject duplicate custom IDs. | Focused provider UI tests: 4 passed, including truthful persistence copy and connection guard checks. | Implemented; preference sync across devices and live provider/model execution remain unverified |

## Security and reliability risks

- Do not expose this build to production traffic until PostgreSQL/RLS roles, migration execution, volatile broker TLS/auth/network isolation, backups, restore procedures, abuse limits, and monitoring are provisioned and verified.
- The API rejects `x-byok-key`; all provider secrets must use authenticated provider connection routes and the volatile broker. Existing frontend localStorage workspace state remains user-controlled and must not be treated as trusted authorization data.
- Routes for billing, invitation delivery, general metrics, and document uploads are not mounted; corresponding UI controls must continue to report unavailable behavior honestly.
- The current product has an 18+ gate. Its policy and market-specific legal readiness are not established by this engineering audit.
- Node test suite has integration cases that skip when infrastructure is absent. Their skips are not evidence of live database/worker operation.

## Verification map

| Subsystem | Existing verification |
| --- | --- |
| Frontend | `npm --workspace frontend test`, `npm --workspace frontend run lint`, `npm run build` |
| API, auth, provider, account, workspace, runs, builds, voice | `npm --workspace backend test` plus `backend/test/*` integration and route tests |
| Migrations and tenant security | schema/migration and DB-context tests; DB-backed tests require configured PostgreSQL |
| Worker, queue, provider execution, verification | worker/task/provider executor unit tests; end-to-end operation needs PostgreSQL and connected provider credentials |
| Browser UX | No Playwright/browser test harness or Chromium executable/package is available in this workspace environment; real browser QA has not been run |

## Issue ledger

| ID | Root cause / affected area | Correction | Verification | Status |
| --- | --- | --- | --- | --- |
| UI-01 | Citation detail popover was hover-only, marked modal despite not being modal, and represented internal `key://` references as navigable anchors. `CitationRenderer.jsx` | Use keyboard-operable disclosure state, render external links only for HTTP(S), show internal references as text, and handle missing/malformed URLs. | Focused citation tests: 3 passed. Full frontend suite: 76 passed. | Resolved |
| RUN-01 | The retry button changed the original run to `planning`, then called the normal submit flow, which creates a second persisted run. The original run could remain falsely active. `App.jsx` | Preserve the original run and announce that the same objective is being submitted as a new run. | Focused retry regression test passed; frontend lint passed with existing warnings. | Resolved |
| CHAT-01 | Chat cards refreshed task state on SSE events but did not restore persisted event messages or timestamps after reload. The task inspector hid the backend task UUID and dependency list. | Run detail now returns up to 50 scoped persisted activity records plus task created/updated timestamps; the chat displays recent events and the inspector exposes backend IDs, timestamps, dependencies, assignment, and output. | Backend route test: 1 passed; focused frontend tests: 8 passed; full backend/frontend suites: 89 passed + 8 skipped / 76 passed. | Resolved for run activity and task inspection |
| CMP-01 | Composer read arbitrary files as text without validation, lacked drag/drop and auto-grow, and did not provide a direct stop control. A Manual/Auto toggle changed state without affecting execution. | Limit to 4 text files, 256 KB each / 512 KB total; reject unsupported documents honestly, support drag/drop, auto-grow, show upload errors, add backend cancellation control, remove the inert mode selector. | Focused composer tests passed; full frontend suite: 76 passed. | Resolved for current text-context workflow; secure file storage and document extraction remain open |
| ENV-01 | `node_modules` contains only `@esbuild/android-arm64@0.25.12`, while the active runtime is `linux-arm64`. The lockfile declares both platform packages. This is a cross-runtime dependency-tree reuse issue, not a missing project dependency. | Reliable environment fix: install dependencies from the lockfile in a clean Linux ARM64 environment dedicated to the build (`npm ci --include=optional`); do not reuse the Termux/Android `node_modules` tree. For local validation, use a separate Linux ARM64 checkout/container so the existing tree and user files remain untouched. | `npm run build` confirms the platform mismatch. Exact-package fetch attempts with default and isolated caches both failed on npm registry cache `ENOENT`; no package or manifest changes were made. The clean-target install/build is not verified here. | Open; requires clean Linux ARM64 dependency install |
| PROD-01 | Live database, provider, email, payments, deployment, backups, and browser QA are not configured/verified. | Provision and validate infrastructure and missing feature integrations before release claims. | Not attempted against live services. | Open |

## Next implementation order

1. Continue page-by-page visual and interaction review for builds, tasks/topology, usage, billing, legal/privacy, providers, agents, account flows, and shared dialogs; inspect mobile/tablet layouts when browser tooling becomes available.
2. Finish token migration where Help Center and dialog surfaces still inherit hardcoded styles; preserve semantic status colors and no-fake-data rules.
3. Refine Orchestration Chat against real run events and persisted tasks. No MAX conversation page exists, so do not create a mock UI while MAX backend work remains deferred.
4. Run focused tests/lint after each section, then full frontend tests/lint. Only attempt a production build from a clean Linux ARM64 dependency environment; do not repeat the known Termux esbuild fetch failure.
4. Run real browser workflows and viewport/accessibility checks if Chromium/Playwright is available; otherwise keep DES-04 open.
5. Build from a clean Linux ARM64 dependency install, preserving this Termux-oriented dependency tree.
6. After the complete frontend redesign is implemented and verified, resume MAX streaming chat, secure document storage/parsing, and approved tool execution on the existing auth/provider foundation.
7. Verify Orchestration Chat end to end with provisioned PostgreSQL, broker, worker, and provider credentials; implement or remove unavailable billing/invitation controls; provision production infrastructure.
