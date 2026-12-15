# MAX isolation

MAX is intentionally disabled in the active K.E.Y product while its design and runtime are developed separately.

## Current boundary

- The active React application does not import or mount `frontend/src/components/max/MaxCompanion.jsx`.
- The MAX-only stylesheet is not loaded by the active application.
- The active Express API does not import or mount `backend/src/routes/max-chat.js` or `backend/src/max/inference.js`.
- MAX source files remain in their dedicated `frontend/src/components/max/`, `backend/src/max/`, and `backend/src/routes/max-chat.js` locations as dormant, isolated implementation assets.
- No MAX inference requests are made by the active K.E.Y application.

## Re-integration rule

Do not re-enable MAX by adding it back to the main app shell or API router. Treat future MAX work as a separate feature project, with its own tests and explicit integration review after K.E.Y core stability is verified.

This isolation does not delete MAX source code or modify customer workspace data.
