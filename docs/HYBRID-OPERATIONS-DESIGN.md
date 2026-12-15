# K.E.Y. Hybrid Operations frontend

## Direction

K.E.Y. uses a hybrid operations environment: a persistent dark navigation and command shell surrounds focused workspaces that can be switched between light and dark themes. The design is information-dense, operational, and calm rather than neon or generic SaaS.

## Visual tokens

- Shell: deep graphite/slate (#121a22, #1b2732, #263541).
- Light work surface: cool neutral canvas (#edf1f4) with white content surfaces.
- Dark work surface: near-black slate (#101820) with raised slate surfaces.
- Primary action: restrained steel blue (#547c9b).
- Success, waiting and failure colors are reserved for actual operational states.
- Interface typography uses a system sans stack; technical identifiers use a monospace stack.
- Controls use compact radii and tabular numerals for IDs, counts and telemetry.

## Theme behavior

The theme switch is in the application command bar. It switches the workspace surface between light and dark while retaining the dark operations shell. The selection is stored in local browser storage under key_theme_v1. If storage is unavailable, the application defaults to light work surfaces.

## Responsive behavior

- Desktop: persistent collapsible navigation rail and command bar.
- Tablet/mobile: off-canvas navigation, compact command bar, reduced page padding and touch-sized controls.
- Data tables preserve readable minimum widths and use horizontal scrolling within their own containers rather than forcing the entire viewport to scroll.
- Reduced-motion preferences are respected.

## Implementation boundaries

- Existing page components, state, authentication, backend API calls and data contracts are retained.
- CSS changes are scoped to .key-app wherever practical.
- No mock agent activity, synthetic telemetry, or fabricated verification is introduced.
- Theme changes are presentational and do not alter backend behavior or permissions.

## Validation status

The styles and application wiring have been committed to the feature branch. A successful production build, browser/device QA, and a passing CI run have not yet been confirmed.
## Known product integration boundary

The current API server exposes orchestration runs and chat-session metadata, but does not mount a dedicated MAX message/conversation runtime endpoint. The frontend must not simulate a connected MAX assistant or claim message persistence until that backend contract exists. The MAX workspace should be designed as a separate surface and connected when its API is available.


## Page reference decisions — pass 1

The first four page directions are user-selected and locked:
- **Orchestrator:** Agentdeck Lite (Figma Community file 1708176901977552941). Adapt the command-first hierarchy and focused work area; keep K.E.Y.'s objective composer and real run state.
- **Tasks & Topology:** AI Workflow Builder / Agent Pipeline Dashboard (Dribbble shot 27275316). Adapt the pipeline hierarchy and inspectable task rows; dependency and agent state must come from actual run data.
- **Agents:** AgentOS (Figma Community file 1668287900487266061). Adapt the workforce roster and configuration hierarchy; preserve K.E.Y.'s actual agent CRUD and model bindings.
- **Providers & Models:** AI SaaS Dashboard (Figma Community file 1607236562357471469). Adapt catalog discovery and connection-management patterns; retain secure server-side credential sessions and current provider limits.

### Reference capture notes

Firecrawl captured the four supplied URLs. The Figma Community pages exposed community-page metadata and cover assets, not the editable design canvas; their extracted generic Figma branding values are not treated as the kit's actual design tokens. The Dribbble page exposed the shot page and site-level branding, not a verified source component library. Therefore this pass applies structural patterns and K.E.Y.'s already-approved visual tokens rather than copying unverified colors, fonts, assets or exact spacing.

### Implementation pass 1

- Added page-scoped visual treatment for Orchestrator, Tasks & Topology, Agents, and Providers & Models.
- Added a stable class hook to the Tasks & Topology workspace for scoped styling.
- Preserved existing React state, API calls, provider credential handling, entitlements, task inspection and agent configuration.
- No new dependencies or external runtime assets were introduced.
- Build, lint, tests, browser QA and mobile-device QA remain unverified on this branch.


## Page reference decisions — pass 2

The next workspace pages follow the previously selected reference library:
- **Shared Memory:** Notion + Langfuse — readable knowledge records with source/trace context.
- **Chat History:** ChatGPT + Linear — session index and execution chronology.
- **Usage & Cost:** Datadog + finance dashboard patterns — compact ledger and cost clarity, not decorative KPI tiles.
- **Projects:** Linear + Asana — project index with useful status and metadata.
- **Plans & Billing:** Stripe Billing — clear plan, entitlement and payment hierarchy.
- **SRE & Telemetry:** Langfuse + Grafana — operational status and trace-oriented information hierarchy.
- **Legal & Privacy:** Vercel Trust Center — document-first trust and disclosure layout.
- **Settings:** Linear + Untitled UI — grouped, compact preference panels.

### Implementation pass 2

Added page-specific styling hooks and responsive visual treatments for Shared Memory, Chat History, Usage & Cost, Projects, Plans & Billing, SRE & Telemetry, Legal & Privacy, and Settings. Existing data, controls, permission checks, backend calls and billing entitlement logic are unchanged. Mobile ledger tables scroll within their own containers. No new dependencies were added. Validation remains pending.


## Page reference decisions — pass 3

- **My Builds:** Cursor + Lovable — prioritize artifact navigation, preview, source and export actions over dashboard-style metrics.
- **Help Center:** Intercom — support search and section navigation with a readable article area.

### Implementation pass 3

Applied additional responsive styling to My Builds and Help Center, including dark-theme surfaces, compact artifact navigation, and a mobile single-column support layout. Existing artifact generation, editing, preview, export and support content logic remains unchanged. No new runtime assets or dependencies were introduced.


## Page reference decisions — pass 4

- **Authentication:** focused account-access dialog in the hybrid operations shell. Server-issued HttpOnly sessions and the server-side 18+ gate remain authoritative.
- **Landing page:** AxonOps AI and selected SaaS landing references translated into a product-led orchestration story. The workflow visual is explicitly illustrative, not live telemetry.
- **Onboarding:** no separate onboarding flow is mounted in the current app. This pass does not invent setup steps or claim provider connections; onboarding remains a separate future integration task.

### Implementation pass 4

- Reworked the standalone LandingPage component into a responsive hybrid-operations entry experience and removed its automatic three-second transition. Parent app callbacks are required; App.jsx does not currently mount this component.
- Restyled the existing authentication dialog for responsive mobile use and accessible focus states.
- Updated sign-in and sign-up error handling to show the server's structured error message when available.
- Preserved the 12-character password minimum, server-side 18+ eligibility gate, legal consent, optional marketing consent and HttpOnly session flow.
- No new dependencies added. Validation pending.
