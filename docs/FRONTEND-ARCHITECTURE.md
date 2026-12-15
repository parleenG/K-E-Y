# K.E.Y. frontend architecture

## Stack and entry points

- React 19 application built with Vite.
- Tailwind CSS utilities plus feature-specific CSS.
- Root frontend workspace: `frontend/`.
- Main application shell and screen implementations: `frontend/src/App.jsx`.
- Global tokens, base styles, and reduced-motion defaults: `frontend/src/index.css`.
- Tailwind configuration: `frontend/tailwind.config.js`.

The application currently uses a state-selected workspace shell in `App.jsx`; it is not organized around a route-per-page router. Before moving a screen or introducing routing, trace the selected-section state, navigation callbacks, dialogs, and tests.

## Screen and component ownership

| Product area | Primary source location | Responsibility |
| --- | --- | --- |
| App shell and workspace navigation | `frontend/src/App.jsx`, `frontend/src/app-shell-polish.css` | Authenticated shell, navigation, active workspace section, responsive drawer and shared overlays. |
| Authentication/account | `frontend/src/App.jsx`, auth/account modal components referenced there | Registration, sign-in, session state, legal consent and account actions backed by API endpoints. |
| Orchestrator | `frontend/src/App.jsx`, `frontend/src/orchestrator-polish.css` | Prompt composer, persisted run lifecycle, task/event display, retry/cancel and final deliverable rendering. |
| My Builds | `frontend/src/App.jsx`, `frontend/src/my-builds-polish.css`, `frontend/src/lib/build-artifacts.js`, `frontend/src/lib/zip.js` | Build library, source files, previews, versions, restore and ZIP export. |
| Projects, agents and project memory | `frontend/src/App.jsx`, `frontend/src/workspace-management-polish.css` | Workspace CRUD and project-scoped memory/agent management. |
| Providers and integrations | `frontend/src/App.jsx`, `frontend/src/integrations-workspace.css` | Provider connection, credential validation, model discovery, renewal, disconnect and integration/agent layouts. |
| Help Center | `frontend/src/HelpCenter.jsx`, related help-center styles | Product help and architecture guidance. |
| MAX companion | `frontend/src/components/max/MaxCompanion.jsx`, `frontend/src/components/max/max-companion.css` | Companion panel, status/voice/character presentation; 3D renderer is deferred until the companion is opened. |
| Citations | `frontend/src/components/results/CitationRenderer.jsx` | Safe rendering of citation sources and keyboard-operable disclosure. |
| Toast notifications | `frontend/src/context/ToastContext.jsx` | Shared toast state and presentation. |

Some UI areas intentionally expose unavailable states because their backend routes/services are not implemented. Check [the API integration audit](API-INTEGRATION-AUDIT.md) before wiring a button to a presumed endpoint.

## Shared utilities and domain logic

| File | Purpose |
| --- | --- |
| `frontend/src/lib/build-artifacts.js` | Parse and merge generated build source files. |
| `frontend/src/lib/zip.js` | Create a ZIP archive for project export. |
| `frontend/src/lib/project-memory-context.js` | Select relevant project memories and bound task context. |
| `frontend/src/lib/orchestration-attachments.js` | Attachment validation, size limits and composer sizing helpers. |
| `frontend/src/lib/usage-ledger.js` | Usage ledger row shaping and CSV export. |
| `frontend/src/lib/provider-routing.js` | Provider route selection, cooldown-aware routing and fallback selection. |
| `frontend/src/lib/voice.js` | Browser dictation and speech helpers. |

Keep domain logic in tested utilities where practical rather than duplicating it inside large JSX event handlers.

## Styling and design system

- `index.css` owns shared CSS variables, typography tokens, base styles, semantic colors, and reduced-motion support.
- `orchestrator-polish.css` owns Orchestrator-specific layout and interaction polish; its accent should reference `--key-orchestration`.
- `app-shell-polish.css` owns shell/navigation treatment.
- `my-builds-polish.css` owns My Builds surface styling.
- `workspace-management-polish.css` owns project/agent/memory management surfaces.
- `integrations-workspace.css` owns Providers/Integrations and agent workspace responsive details.
- `components/max/max-companion.css` owns MAX companion presentation.

The restored UI direction is a light, compact, mobile-first workspace with a slate/blue foundation. Preserve focus-visible affordances, touch usability, responsive narrow-screen layouts, and reduced-motion behavior. Do not force unrelated palette tokens from historical design notes onto the restored interface.

## State and data boundaries

- Signed-in workspace resources should hydrate from the authenticated backend and reflect persisted server state.
- Local browser preferences and signed-out draft state are not an authorization boundary and must not be treated as durable server data.
- Provider API keys must not be stored in localStorage, sessionStorage, IndexedDB, URLs, component persistence, or frontend logs. The browser submits credentials through the authenticated provider connection flow; the server owns the volatile session.
- Run/task progress, cancellation, retry and completion must be driven by backend run/task state and events. Do not invent local completion state.
- MAX general conversation uses its authenticated managed chat endpoint; build objectives remain routed through the Orchestrator workflow.

## Frontend tests and validation

Tests live in `frontend/test/` and use Node's built-in test runner. They cover shell behavior, auth/legal flows, orchestration, provider UI/session behavior, MAX integration, builds, citations, usage, workspace management and responsive/accessibility contracts.

```sh
npm run test --workspace=frontend
npm run lint --workspace=frontend
npm run build --workspace=frontend
```

When adding a component, test the behavior and API contract rather than only asserting that a CSS class exists. For visual changes, include keyboard, reduced-motion, narrow mobile, and desktop checks. Browser-level QA remains a separate release gate.
