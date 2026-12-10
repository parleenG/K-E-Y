# KEY frontend identity boundary

The reconstructed Gemini UI is branded as KEY and all its browser-storage prefixes now use the key_ namespace. This prevents local development on the same browser origin from reading or overwriting the original RavenX app's ravenx_ keys.

The original Gemini source snapshot in source/gemini-frontend-source.txt remains unchanged for provenance. The KEY frontend is the only file changed by this branding pass.

This namespace change does not make browser storage secure. Provider credentials, sessions, workspace membership, runs, and memory must move to the authenticated backend. The existing local vault implementation remains subject to the security findings in API-INTEGRATION-AUDIT.md.
