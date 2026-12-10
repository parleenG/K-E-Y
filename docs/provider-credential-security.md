# KEY provider credential and authorization security

## Current BYOK behavior

KEY accepts provider API keys through its authenticated backend API. The backend encrypts each credential with AES-256-GCM envelope encryption before writing it to `provider_connections`. Each credential gets a random data-encryption key; that key is wrapped by the configured vault master key. The authenticated context (workspace, connection, provider and key version) is bound as AES-GCM additional authenticated data.

The API response deliberately omits ciphertext, nonce, wrapped key and plaintext credential. The browser should retain the secret only in the input state long enough to submit it, then clear the field. Do not place provider credentials in localStorage, sessionStorage, IndexedDB, URLs, analytics, error messages or client-side logs.

## Production requirements before public launch

- Move `KEY_VAULT_MASTER_KEY` from a general application environment variable to a managed KMS/HSM-backed key-encryption service. Keep only a key reference in application configuration where possible.
- Establish key versioning, rotation and re-wrapping procedures before rotating a production key. Never rotate the active key without a migration plan for existing wrapped data keys.
- Restrict vault decryption to the provider execution service. Do not expose decrypt endpoints or return decrypted credentials to the browser.
- Redact authorization headers, request bodies, provider error bodies and secrets from logs, traces and support diagnostics.
- Apply strict egress allowlists to provider hosts, use TLS certificate verification, request timeouts, per-user/workspace quotas and abuse controls. The current Express rate-limit defaults are process-local; use a shared Redis-compatible store before running multiple API instances so limits cannot be bypassed by load balancing.
- Ensure disconnect/delete removes the encrypted credential and that deletion/retention policy covers backups and audit metadata.
- Review provider sharing permissions. Workspace members should not automatically be allowed to reveal, export or replace another member's provider credential.
- Explain clearly that prompts and files sent to an AI provider are processed by that provider under its own terms and retention settings. BYOK protects the credential; it does not keep prompt content from the selected provider.

## Provider-specific authorization reality

| Provider/API product | Official authentication position | KEY implementation decision |
| --- | --- | --- |
| OpenAI API | API keys and short-lived workload identity federation credentials are documented. This is not a general consumer ChatGPT-account OAuth grant. | Keep API-key BYOK. Consider workload identity federation only for eligible customer cloud identities and after a separate integration review. |
| Anthropic Claude Platform API | API keys and workload identity federation are supported. Claude Platform OAuth for linked billing is a separate beta product with eligibility and identity-provider requirements. | Keep API-key BYOK as the standard path. Evaluate linked-billing OAuth only after Anthropic approves KEY's app and commercial use. |
| Google Gemini Developer API | The current `generativelanguage.googleapis.com/v1beta` integration uses an API key. Google Cloud's Gemini platform supports Application Default Credentials, which is a different Cloud/Vertex-style integration path. | Keep BYOK for the existing Gemini Developer API connector. Treat Google Cloud/Vertex AI as a distinct connector with its own project, region, IAM and billing setup. |

Official references:
- OpenAI API authentication: https://developers.openai.com/api/reference/overview
- OpenAI workload identity federation: https://developers.openai.com/api/docs/guides/api-keys
- Anthropic authentication: https://platform.claude.com/docs/en/manage-claude/authentication
- Anthropic linked-billing OAuth beta: https://platform.claude.com/docs/en/manage-claude/oauth-apps/overview
- Google Cloud Gemini authentication: https://docs.cloud.google.com/gemini/platform/models/start

## Authorization vs API keys

The connection UI should offer an official authorization flow only after a provider has documented and approved a third-party OAuth/API authorization method for this exact product use case. Do not treat a consumer ChatGPT/Claude subscription login as permission to call a provider's paid API, and do not automate browser login or collect provider passwords.

For each supported OAuth integration, implement a provider-specific adapter with:
- Authorization Code flow with PKCE where supported.
- A cryptographically random, single-use state value bound to the signed-in user, workspace and provider.
- Exact redirect URI validation and strict state expiry.
- Server-side token exchange; access and refresh tokens encrypted using the same vault boundary.
- Minimal scopes, refresh-token rotation handling, revocation and disconnect behavior.
- No tokens in frontend storage, URLs after callback, logs or analytics.

Do not display a generic "Connect account" button for a provider until its official flow, API entitlement, terms and review requirements have been verified. Where OAuth is unavailable, use encrypted BYOK and make the distinction clear.

## Data minimization

Prompts, task instructions, outputs and memory are separate sensitive data from provider credentials. They require their own retention, deletion, access-control and encryption-at-rest review. Database RLS is tenant isolation, not end-to-end encryption. KEY must not promise that it cannot access data that its orchestration service must process.
