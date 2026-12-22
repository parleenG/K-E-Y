-- Explicit per-agent activation for saved Agent Skills.
CREATE UNIQUE INDEX workspace_extensions_workspace_id_id_uq
  ON public.workspace_extensions(workspace_id,id);

ALTER TABLE public.workspace_extension_events
  DROP CONSTRAINT IF EXISTS workspace_extension_events_event_type_check;
ALTER TABLE public.workspace_extension_events
  ADD CONSTRAINT workspace_extension_events_event_type_check
  CHECK (event_type IN ('skill_saved','skill_uninstalled','skill_assigned','skill_unassigned'));

CREATE TABLE public.agent_skill_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL,
  extension_id uuid NOT NULL,
  assigned_by uuid NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,agent_id,extension_id),
  FOREIGN KEY (workspace_id,agent_id)
    REFERENCES public.agents(workspace_id,id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id,extension_id)
    REFERENCES public.workspace_extensions(workspace_id,id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id,assigned_by)
    REFERENCES public.workspace_memberships(workspace_id,user_id) ON DELETE RESTRICT
);
CREATE INDEX agent_skill_assignments_agent_status_idx
  ON public.agent_skill_assignments(workspace_id,agent_id,status,created_at);
CREATE INDEX agent_skill_assignments_extension_idx
  ON public.agent_skill_assignments(workspace_id,extension_id,status);

ALTER TABLE public.agent_skill_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_skill_assignments FORCE ROW LEVEL SECURITY;
CREATE POLICY agent_skill_assignments_member_access ON public.agent_skill_assignments
  USING (
    workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=agent_skill_assignments.workspace_id
        AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status='active'
    )
  )
  WITH CHECK (
    workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=agent_skill_assignments.workspace_id
        AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status='active'
    )
  );

GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.agent_skill_assignments TO key_app_runtime;
