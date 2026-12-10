

## Membership RLS hardening
Migration 003 separates membership reads from inserts. Runtime users can read their own membership and membership rows in the selected workspace. The only direct insert allowed is the authenticated user's own active owner membership in the transaction-scoped workspace, which supports initial personal-workspace creation. There are deliberately no direct UPDATE or DELETE RLS policies for memberships; invitations, role changes, removals and ownership transfer must be implemented as narrowly scoped audited server operations rather than arbitrary row updates.
