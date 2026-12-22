-- Workspace-scoped library for reviewed Agent Skills.
-- This stores SKILL.md instructions only; it never executes repository code.
CREATE TABLE public.workspace_extensions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by uuid NOT NULL,
  extension_type text NOT NULL CHECK (extension_type = 'agent_skill'),
  source_type text NOT NULL DEFAULT 'github' CHECK (source_type = 'github'),
  repository_full_name text NOT NULL
    CHECK (repository_full_name ~ '^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$'),
  repository_url text NOT NULL
    CHECK (repository_url ~ '^https://github[.]com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/?$'),
  commit_sha text NOT NULL CHECK (commit_sha ~ '^[a-f0-9]{40}$'),
  manifest_path text NOT NULL
    CHECK (manifest_path ~ '^([A-Za-z0-9_.-]+/)+SKILL[.]md
  manifest_sha256 char(64) NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  name text NOT NULL CHECK (name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(name) <= 64),
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 1024),
  manifest_content text NOT NULL CHECK (octet_length(manifest_content) BETWEEN 1 AND 65536),
  license_spdx_id text CHECK (license_spdx_id IS NULL OR length(license_spdx_id) <= 80),
  status text NOT NULL DEFAULT 'saved' CHECK (status IN ('saved','disabled','removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,repository_full_name,commit_sha,manifest_path),
  FOREIGN KEY (workspace_id,created_by)
    REFERENCES public.workspace_memberships(workspace_id,user_id) ON DELETE RESTRICT
);
CREATE INDEX workspace_extensions_workspace_status_idx
  ON public.workspace_extensions(workspace_id,status,created_at DESC);

CREATE TABLE public.workspace_extension_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  extension_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('skill_saved','skill_uninstalled')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id,actor_user_id)
    REFERENCES public.workspace_memberships(workspace_id,user_id) ON DELETE RESTRICT
);
CREATE INDEX workspace_extension_events_workspace_recent_idx
  ON public.workspace_extension_events(workspace_id,created_at DESC);
CREATE INDEX workspace_extension_events_extension_idx
  ON public.workspace_extension_events(workspace_id,extension_id,created_at DESC);

ALTER TABLE public.workspace_extensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_extensions FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_extensions_member_access ON public.workspace_extensions
  USING (
    workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=workspace_extensions.workspace_id
        AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status='active'
    )
  )
  WITH CHECK (
    workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=workspace_extensions.workspace_id
        AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status='active'
    )
  );

ALTER TABLE public.workspace_extension_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_extension_events FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_extension_events_member_access ON public.workspace_extension_events
  USING (
    workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=workspace_extension_events.workspace_id
        AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status='active'
    )
  )
  WITH CHECK (
    workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=workspace_extension_events.workspace_id
        AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status='active'
    )
  );

GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.workspace_extensions TO key_app_runtime;
GRANT SELECT,INSERT ON TABLE public.workspace_extension_events TO key_app_runtime;
),\n  CHECK (manifest_path !~ '(^|/)[.]{1,2}(/|$)'),
  manifest_sha256 char(64) NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  name text NOT NULL CHECK (name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(name) <= 64),
  description text NOT NULL CHECK (length(description) BETWEEN 1 AND 1024),
  manifest_content text NOT NULL CHECK (octet_length(manifest_content) BETWEEN 1 AND 65536),
  license_spdx_id text CHECK (license_spdx_id IS NULL OR length(license_spdx_id) <= 80),
  status text NOT NULL DEFAULT 'saved' CHECK (status IN ('saved','disabled','removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id,repository_full_name,commit_sha,manifest_path),
  FOREIGN KEY (workspace_id,created_by)
    REFERENCES public.workspace_memberships(workspace_id,user_id) ON DELETE RESTRICT
);
CREATE INDEX workspace_extensions_workspace_status_idx
  ON public.workspace_extensions(workspace_id,status,created_at DESC);

CREATE TABLE public.workspace_extension_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  extension_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('skill_saved','skill_uninstalled')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workspace_id,actor_user_id)
    REFERENCES public.workspace_memberships(workspace_id,user_id) ON DELETE RESTRICT
);
CREATE INDEX workspace_extension_events_workspace_recent_idx
  ON public.workspace_extension_events(workspace_id,created_at DESC);
CREATE INDEX workspace_extension_events_extension_idx
  ON public.workspace_extension_events(workspace_id,extension_id,created_at DESC);

ALTER TABLE public.workspace_extensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_extensions FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_extensions_member_access ON public.workspace_extensions
  USING (
    workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=workspace_extensions.workspace_id
        AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status='active'
    )
  )
  WITH CHECK (
    workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=workspace_extensions.workspace_id
        AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status='active'
    )
  );

ALTER TABLE public.workspace_extension_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_extension_events FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_extension_events_member_access ON public.workspace_extension_events
  USING (
    workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=workspace_extension_events.workspace_id
        AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status='active'
    )
  )
  WITH CHECK (
    workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id=workspace_extension_events.workspace_id
        AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
        AND m.status='active'
    )
  );

GRANT SELECT,INSERT,UPDATE,DELETE ON TABLE public.workspace_extensions TO key_app_runtime;
GRANT SELECT,INSERT ON TABLE public.workspace_extension_events TO key_app_runtime;
