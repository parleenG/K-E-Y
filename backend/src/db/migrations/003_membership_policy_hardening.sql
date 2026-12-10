DROP POLICY IF EXISTS memberships_scoped_access ON workspace_memberships;

CREATE POLICY memberships_select_scoped ON workspace_memberships
 FOR SELECT
 USING (
   user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
   OR workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
 );

CREATE POLICY memberships_insert_self_owner ON workspace_memberships
 FOR INSERT
 WITH CHECK (
   user_id=NULLIF(current_setting('key.user_id',true),'')::uuid
   AND workspace_id=NULLIF(current_setting('key.workspace_id',true),'')::uuid
   AND role='owner'
   AND status='active'
 );
