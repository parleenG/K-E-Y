CREATE TABLE users (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 email text NOT NULL,
 display_name text NOT NULL DEFAULT '',
 password_hash text,
 email_verified_at timestamptz,
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','pending')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_unique ON users (lower(email));

CREATE TABLE workspaces (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL,
 slug text NOT NULL UNIQUE,
 owner_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 plan_code text NOT NULL DEFAULT 'free',
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workspace_memberships (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member')),
 status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','invited','suspended')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (workspace_id,user_id),
 UNIQUE (workspace_id,id)
);
CREATE INDEX workspace_memberships_user_idx ON workspace_memberships (user_id,status);

CREATE TABLE sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 token_hash bytea NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL,
 last_seen_at timestamptz,
 revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_active_idx ON sessions (user_id,expires_at) WHERE revoked_at IS NULL;

CREATE TABLE provider_connections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL,
 owner_user_id uuid NOT NULL,
 provider text NOT NULL,
 display_name text NOT NULL,
 secret_ciphertext bytea NOT NULL,
 secret_nonce bytea NOT NULL CHECK (octet_length(secret_nonce)=12),
 wrapped_data_key bytea NOT NULL,
 encryption_key_version text NOT NULL,
 status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected','disabled','needs_reconnect')),
 last_validated_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (workspace_id,id),
 FOREIGN KEY (workspace_id,owner_user_id)
   REFERENCES workspace_memberships(workspace_id,user_id) ON DELETE CASCADE
);
CREATE INDEX provider_connections_workspace_idx ON provider_connections (workspace_id,status);

CREATE TABLE projects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL,
 created_by uuid NOT NULL,
 name text NOT NULL,
 description text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (workspace_id,id),
 FOREIGN KEY (workspace_id,created_by)
   REFERENCES workspace_memberships(workspace_id,user_id) ON DELETE RESTRICT
);
CREATE INDEX projects_workspace_updated_idx ON projects (workspace_id,updated_at DESC);

CREATE TABLE agents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL,
 project_id uuid,
 provider_connection_id uuid,
 name text NOT NULL,
 role text NOT NULL DEFAULT 'worker',
 model_id text,
 capability_tags text[] NOT NULL DEFAULT '{}',
 configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
 status text NOT NULL DEFAULT 'idle' CHECK (status IN ('idle','busy','paused','disabled')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (workspace_id,id),
 FOREIGN KEY (workspace_id,project_id) REFERENCES projects(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY (workspace_id,provider_connection_id) REFERENCES provider_connections(workspace_id,id) ON DELETE SET NULL
);
CREATE INDEX agents_workspace_project_idx ON agents (workspace_id,project_id);

CREATE TABLE runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL,
 project_id uuid,
 created_by uuid NOT NULL,
 objective text NOT NULL,
 status text NOT NULL DEFAULT 'queued'
   CHECK (status IN ('queued','planning','running','waiting_approval','verifying','completed','failed','cancelled')),
 idempotency_key text,
 input jsonb NOT NULL DEFAULT '{}'::jsonb,
 result jsonb,
 started_at timestamptz,
 completed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (workspace_id,id),
 FOREIGN KEY (workspace_id,project_id) REFERENCES projects(workspace_id,id) ON DELETE SET NULL,
 FOREIGN KEY (workspace_id,created_by) REFERENCES workspace_memberships(workspace_id,user_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX runs_workspace_idempotency_unique ON runs (workspace_id,idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX runs_workspace_recent_idx ON runs (workspace_id,created_at DESC);

CREATE TABLE run_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL,
 run_id uuid NOT NULL,
 task_key text NOT NULL,
 title text NOT NULL,
 instructions text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'pending'
   CHECK (status IN ('pending','ready','running','waiting_approval','verifying','completed','failed','cancelled')),
 assigned_agent_id uuid,
 assigned_provider_connection_id uuid,
 input jsonb NOT NULL DEFAULT '{}'::jsonb,
 result jsonb,
 attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count>=0),
 max_attempts integer NOT NULL DEFAULT 2 CHECK (max_attempts BETWEEN 0 AND 10),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (workspace_id,id),
 UNIQUE (run_id,task_key),
 FOREIGN KEY (workspace_id,run_id) REFERENCES runs(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY (workspace_id,assigned_agent_id) REFERENCES agents(workspace_id,id) ON DELETE SET NULL,
 FOREIGN KEY (workspace_id,assigned_provider_connection_id) REFERENCES provider_connections(workspace_id,id) ON DELETE SET NULL
);
CREATE INDEX run_tasks_run_status_idx ON run_tasks (workspace_id,run_id,status);

CREATE TABLE run_task_dependencies (
 workspace_id uuid NOT NULL,
 run_id uuid NOT NULL,
 task_id uuid NOT NULL,
 depends_on_task_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (workspace_id,task_id,depends_on_task_id),
 CHECK (task_id<>depends_on_task_id),
 FOREIGN KEY (workspace_id,run_id) REFERENCES runs(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY (workspace_id,task_id) REFERENCES run_tasks(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY (workspace_id,depends_on_task_id) REFERENCES run_tasks(workspace_id,id) ON DELETE CASCADE
);

CREATE TABLE run_events (
 id bigserial PRIMARY KEY,
 workspace_id uuid NOT NULL,
 run_id uuid NOT NULL,
 task_id uuid,
 event_type text NOT NULL,
 message text NOT NULL DEFAULT '',
 payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY (workspace_id,run_id) REFERENCES runs(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY (workspace_id,task_id) REFERENCES run_tasks(workspace_id,id) ON DELETE SET NULL
);
CREATE INDEX run_events_workspace_cursor_idx ON run_events (workspace_id,id);
CREATE INDEX run_events_run_cursor_idx ON run_events (workspace_id,run_id,id);

CREATE TABLE memory_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id uuid NOT NULL,
 project_id uuid,
 owner_user_id uuid,
 scope text NOT NULL CHECK (scope IN ('workspace','project','user','agent','task')),
 source_type text NOT NULL,
 content text NOT NULL,
 metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
 retention_expires_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (workspace_id,id),
 FOREIGN KEY (workspace_id,project_id) REFERENCES projects(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY (workspace_id,owner_user_id) REFERENCES workspace_memberships(workspace_id,user_id) ON DELETE CASCADE
);
CREATE INDEX memory_items_scope_recent_idx ON memory_items (workspace_id,scope,created_at DESC);
CREATE INDEX memory_items_retention_idx ON memory_items (retention_expires_at) WHERE retention_expires_at IS NOT NULL;

CREATE TABLE audit_logs (
 id bigserial PRIMARY KEY,
 workspace_id uuid,
 actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
 action text NOT NULL,
 resource_type text NOT NULL,
 resource_id text,
 request_id uuid,
 metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_workspace_recent_idx ON audit_logs (workspace_id,id DESC);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_self_access ON users
 USING (id=NULLIF(current_setting('key.user_id',true),'')::uuid)
 WITH CHECK (id=NULLIF(current_setting('key.user_id',true),'')::uuid);

ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY sessions_self_access ON sessions
 USING (user_id=NULLIF(current_setting('key.user_id',true),'')::uuid)
 WITH CHECK (user_id=NULLIF(current_setting('key.user_id',true),'')::uuid);

ALTER TABLE workspace_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspace_memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY memberships_scoped_access ON workspace_memberships
 USING (
   user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
   OR workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
 )
 WITH CHECK (workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid);

ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces FORCE ROW LEVEL SECURITY;
CREATE POLICY workspaces_member_access ON workspaces
 USING (
   owner_user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
   OR EXISTS (
     SELECT 1 FROM workspace_memberships m
     WHERE m.workspace_id=workspaces.id
       AND m.user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
       AND m.status='active'
   )
 )
 WITH CHECK (owner_user_id=NULLIF(current_setting('key.user_id',true),'')::uuid);

DO $$
DECLARE table_name text;
BEGIN
 FOREACH table_name IN ARRAY ARRAY[
   'provider_connections','projects','agents','runs','run_tasks',
   'run_task_dependencies','run_events','memory_items','audit_logs'
 ]
 LOOP
   EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',table_name);
   EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',table_name);
   EXECUTE format(
     'CREATE POLICY workspace_member_access ON %I USING ('
     || 'workspace_id=NULLIF(current_setting(''key.workspace_id'',true),'''')::uuid '
     || 'AND EXISTS (SELECT 1 FROM workspace_memberships m '
     || 'WHERE m.workspace_id=%I.workspace_id '
     || 'AND m.user_id=NULLIF(current_setting(''key.user_id'',true),'''')::uuid '
     || 'AND m.status=''active'')) WITH CHECK ('
     || 'workspace_id=NULLIF(current_setting(''key.workspace_id'',true),'''')::uuid '
     || 'AND EXISTS (SELECT 1 FROM workspace_memberships m '
     || 'WHERE m.workspace_id=%I.workspace_id '
     || 'AND m.user_id=NULLIF(current_setting(''key.user_id'',true),'''')::uuid '
     || 'AND m.status=''active''))',
     table_name,table_name,table_name
   );
 END LOOP;
END $$;
