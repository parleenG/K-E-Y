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
