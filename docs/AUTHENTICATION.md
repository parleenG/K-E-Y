

## Membership RLS hardening
Migration 003 separates membership reads from inserts. Runtime users can read their own membership and membership rows in the selected workspace. The only direct insert allowed is the authenticated user's own active owner membership in the transaction-scoped workspace, which supports initial personal-workspace creation. There are deliberately no direct UPDATE or DELETE RLS policies for memberships; invitations, role changes, removals and ownership transfer must be implemented as narrowly scoped audited server operations rather than arbitrary row updates.


Account consent records are stored in the RLS-protected account_consents table. The current frontend legal bundle is recorded as version 2026.1.0. Marketing preference is recorded separately from the required Terms/Privacy acceptance. The shipped UI currently declares an 18+ product gate; the API validates date of birth server-side and stores only age-verification evidence/policy version, not the raw date. This is a current product setting, not a claim that one age threshold is globally compliant; market-specific policy and legal review remain required before launch.
