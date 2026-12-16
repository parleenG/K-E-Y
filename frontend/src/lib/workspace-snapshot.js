const SNAPSHOT_KEYS = Object.freeze([
  'key_workspace_id',
  'key_projects_v1',
  'key_providers_v1',
  'key_agents_v1',
  'key_runs_v1',
  'key_sessions_v1',
  'key_memories_v1',
  'key_builds_v1'
]);

const PROVIDER_METADATA_FIELDS = Object.freeze([
  'id',
  'workspaceId',
  'serverConnectionId',
  'typeId',
  'name',
  'baseUrl',
  'organizationId',
  'enabled',
  'status',
  'lastTestedAt',
  'lastLatencyMs',
  'maskedKey',
  'credentialExpiresAt'
]);

export function clearWorkspaceSnapshot(storage) {
  for (const key of SNAPSHOT_KEYS) {
    try {
      storage.removeItem(key);
    } catch {
      // Continue clearing the remaining keys if storage is partially unavailable.
    }
  }
}

export function sanitizeProviderSnapshot(providers) {
  if (!Array.isArray(providers)) return [];
  return providers
    .filter((provider) => provider && typeof provider === 'object' && !Array.isArray(provider))
    .map((provider) => Object.fromEntries(
      PROVIDER_METADATA_FIELDS
        .filter((field) => provider[field] !== undefined)
        .map((field) => [field, provider[field]])
    ));
}
