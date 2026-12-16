# MAX — isolated development workspace

MAX is intentionally not part of the active K.E.Y runtime.

## Boundaries

- `frontend/` contains the dormant React companion and 3D character source.
- `backend/` contains the dormant MAX chat/inference route, its tests, and the minimal auth/database adapters it currently depends on.
- No MAX module is imported by K.E.Y's active frontend or registered by its active API server.
- MAX's existing database tables/migrations remain in Supabase as dormant schema. They are not used by K.E.Y's active API. Do not drop them without a separately reviewed data-retention migration.

## Development

Frontend dependencies are isolated in `frontend/package.json`. Backend dependencies and tests are isolated in `backend/package.json`.

MAX is a development archive, not yet a separately deployable product. Its auth adapter is copied from the K.E.Y implementation and must be replaced with an independently reviewed identity boundary before standalone deployment.

## K.E.Y release rule

The K.E.Y root workspace must not add MAX back to its imports, runtime routes, test discovery, or dependencies.
