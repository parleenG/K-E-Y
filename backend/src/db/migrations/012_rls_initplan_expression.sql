-- Refine policy expressions to use direct uncorrelated setting subqueries.
-- This is equivalent to migration 011's NULLIF/cast logic, but follows the
-- optimizer-recognized initPlan form documented for RLS policies.

-- Evaluate stable session settings once per statement rather than once per row.
-- Keep each policy scoped to the least-privileged runtime roles that need it.
-- The worker retains workspace-scoped access to execution data and its separate
-- queue-claim policy; it does not inherit account or administrative access.

ALTER POLICY account_consents_self_access ON public.account_consents
  TO key_app_runtime
  USING (user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid)
  WITH CHECK (user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid);

ALTER POLICY users_self_access ON public.users
  TO key_app_runtime
  USING (id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid)
  WITH CHECK (id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid);

ALTER POLICY sessions_self_access ON public.sessions
  TO key_app_runtime
  USING (user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid)
  WITH CHECK (user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid);

ALTER POLICY memberships_select_scoped ON public.workspace_memberships
  TO key_app_runtime, key_worker
  USING (
    user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
    OR workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
  );

ALTER POLICY memberships_insert_self_owner ON public.workspace_memberships
  TO key_app_runtime
  WITH CHECK (
    user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
    AND workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND role = 'owner'
    AND status = 'active'
  );

ALTER POLICY workspaces_member_access ON public.workspaces
  TO key_app_runtime
  USING (
    owner_user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
    OR EXISTS (
      SELECT 1
      FROM public.workspace_memberships AS m
      WHERE m.workspace_id = workspaces.id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    owner_user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
  );

ALTER POLICY workspace_member_access ON public.agents
  TO key_app_runtime
  USING (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = agents.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = agents.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  );

ALTER POLICY workspace_member_access ON public.audit_logs
  TO key_app_runtime
  USING (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = audit_logs.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = audit_logs.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  );

ALTER POLICY workspace_member_access ON public.memory_items
  TO key_app_runtime
  USING (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = memory_items.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = memory_items.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  );

ALTER POLICY workspace_member_access ON public.projects
  TO key_app_runtime
  USING (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = projects.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = projects.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  );

ALTER POLICY workspace_member_access ON public.provider_connections
  TO key_app_runtime, key_worker
  USING (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = provider_connections.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = provider_connections.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  );

ALTER POLICY workspace_member_access ON public.run_events
  TO key_app_runtime, key_worker
  USING (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = run_events.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = run_events.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  );

ALTER POLICY run_queue_workspace_access ON public.run_queue
  TO key_app_runtime
  USING (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = run_queue.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = run_queue.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  );

ALTER POLICY workspace_member_access ON public.run_task_dependencies
  TO key_app_runtime, key_worker
  USING (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = run_task_dependencies.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = run_task_dependencies.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  );

ALTER POLICY workspace_member_access ON public.run_tasks
  TO key_app_runtime, key_worker
  USING (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = run_tasks.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = run_tasks.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  );

ALTER POLICY workspace_member_access ON public.runs
  TO key_app_runtime, key_worker
  USING (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = runs.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  )
  WITH CHECK (
    workspace_id = NULLIF((SELECT current_setting('key.workspace_id', true)), '')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships AS m
      WHERE m.workspace_id = runs.workspace_id
        AND m.user_id = NULLIF((SELECT current_setting('key.user_id', true)), '')::uuid
        AND m.status = 'active'
    )
  );
