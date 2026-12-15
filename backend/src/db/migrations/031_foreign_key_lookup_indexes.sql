-- Index referencing columns for the existing tenant-scoped foreign keys.
-- These indexes support parent-row updates/deletes and scoped joins as data grows.

CREATE INDEX IF NOT EXISTS agents_workspace_provider_connection_idx
  ON public.agents (workspace_id, provider_connection_id);
CREATE INDEX IF NOT EXISTS audit_logs_actor_user_id_idx
  ON public.audit_logs (actor_user_id);
CREATE INDEX IF NOT EXISTS build_artifact_versions_workspace_created_by_idx
  ON public.build_artifact_versions (workspace_id, created_by);
CREATE INDEX IF NOT EXISTS build_artifact_versions_workspace_source_run_idx
  ON public.build_artifact_versions (workspace_id, source_run_id);
CREATE INDEX IF NOT EXISTS build_artifacts_workspace_created_by_idx
  ON public.build_artifacts (workspace_id, created_by);
CREATE INDEX IF NOT EXISTS build_artifacts_workspace_project_idx
  ON public.build_artifacts (workspace_id, project_id);
CREATE INDEX IF NOT EXISTS memory_items_workspace_owner_user_idx
  ON public.memory_items (workspace_id, owner_user_id);
CREATE INDEX IF NOT EXISTS projects_workspace_created_by_idx
  ON public.projects (workspace_id, created_by);
CREATE INDEX IF NOT EXISTS provider_connections_workspace_owner_user_idx
  ON public.provider_connections (workspace_id, owner_user_id);
CREATE INDEX IF NOT EXISTS run_events_workspace_task_idx
  ON public.run_events (workspace_id, task_id);
CREATE INDEX IF NOT EXISTS run_queue_workspace_user_idx
  ON public.run_queue (workspace_id, user_id);
CREATE INDEX IF NOT EXISTS run_task_dependencies_workspace_depends_on_idx
  ON public.run_task_dependencies (workspace_id, depends_on_task_id);
CREATE INDEX IF NOT EXISTS run_task_dependencies_workspace_run_idx
  ON public.run_task_dependencies (workspace_id, run_id);
CREATE INDEX IF NOT EXISTS run_tasks_workspace_assigned_agent_idx
  ON public.run_tasks (workspace_id, assigned_agent_id);
CREATE INDEX IF NOT EXISTS run_tasks_workspace_assigned_provider_idx
  ON public.run_tasks (workspace_id, assigned_provider_connection_id);
CREATE INDEX IF NOT EXISTS runs_workspace_created_by_idx
  ON public.runs (workspace_id, created_by);
CREATE INDEX IF NOT EXISTS runs_workspace_project_idx
  ON public.runs (workspace_id, project_id);
CREATE INDEX IF NOT EXISTS workspaces_owner_user_id_idx
  ON public.workspaces (owner_user_id);

INSERT INTO public.schema_migrations(version)
VALUES ('031_foreign_key_lookup_indexes.sql')
ON CONFLICT(version) DO NOTHING;
