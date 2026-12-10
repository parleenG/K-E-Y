CREATE TABLE build_artifacts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL,
 project_id uuid,
 created_by uuid NOT NULL,
 title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
 objective text NOT NULL DEFAULT '',
 current_version integer NOT NULL DEFAULT 0 CHECK (current_version >= 0),
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (workspace_id,id),
 FOREIGN KEY (workspace_id,project_id) REFERENCES projects(workspace_id,id) ON DELETE RESTRICT,
 FOREIGN KEY (workspace_id,created_by) REFERENCES workspace_memberships(workspace_id,user_id) ON DELETE RESTRICT
);
CREATE INDEX build_artifacts_workspace_updated_idx ON build_artifacts (workspace_id,updated_at DESC);

CREATE TABLE build_artifact_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL,
 build_id uuid NOT NULL,
 version integer NOT NULL CHECK (version > 0),
 source_run_id uuid,
 created_by uuid NOT NULL,
 change_request text NOT NULL DEFAULT '',
 change_summary text NOT NULL DEFAULT '',
 language text NOT NULL DEFAULT 'html' CHECK (language IN ('html','react','multi-file')),
 html_doc text NOT NULL,
 source_files jsonb NOT NULL DEFAULT '[]'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (workspace_id,id),
 UNIQUE (workspace_id,build_id,version),
 FOREIGN KEY (workspace_id,build_id) REFERENCES build_artifacts(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY (workspace_id,source_run_id) REFERENCES runs(workspace_id,id) ON DELETE RESTRICT,
 FOREIGN KEY (workspace_id,created_by) REFERENCES workspace_memberships(workspace_id,user_id) ON DELETE RESTRICT,
 CHECK (octet_length(html_doc) <= 2097152),
 CHECK (octet_length(change_request) <= 10000),
 CHECK (octet_length(change_summary) <= 10000),
 CHECK (jsonb_typeof(source_files) = 'array')
);
CREATE INDEX build_versions_recent_idx ON build_artifact_versions (workspace_id,build_id,version DESC);

ALTER TABLE build_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE build_artifacts FORCE ROW LEVEL SECURITY;
CREATE POLICY build_artifacts_workspace_access ON build_artifacts
 USING (
  workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM workspace_memberships m
    WHERE m.workspace_id=build_artifacts.workspace_id
      AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
      AND m.status='active')
 )
 WITH CHECK (
  workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM workspace_memberships m
    WHERE m.workspace_id=build_artifacts.workspace_id
      AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
      AND m.status='active')
 );

ALTER TABLE build_artifact_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE build_artifact_versions FORCE ROW LEVEL SECURITY;
CREATE POLICY build_artifact_versions_workspace_access ON build_artifact_versions
 USING (
  workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM workspace_memberships m
    WHERE m.workspace_id=build_artifact_versions.workspace_id
      AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
      AND m.status='active')
 )
 WITH CHECK (
  workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM workspace_memberships m
    WHERE m.workspace_id=build_artifact_versions.workspace_id
      AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
      AND m.status='active')
 );
