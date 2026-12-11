# K.E.Y. provider credential and authorization security

## Current BYOK behavior

K.E.Y. accepts provider API keys through authenticated provider connection and reconnect endpoints. The key is passed to the shared volatile credential broker and is not written to PostgreSQL, task queues, browser storage, logs, analytics or permanent application files.

PostgreSQL stores only non-secret provider metadata. Task records carry provider connection IDs and model IDs, never API keys. The API and isolated task workers share the broker. The broker uses Redis with RDB snapshots and append-only persistence disabled, and the application refuses credential operations when it cannot verify those settings.

Provider sessions use a 24-hour sliding TTL. Provider requests and a visible-tab heartbeat renew the session while the user is actively using K.E.Y. Closing the app does not immediately clear the session. Broker/Redis restart, loss of volatile memory, or 24 hours without renewal requires the user to reconnect. Disable and disconnect delete the session immediately.

See docs/PROVIDER-CREDENTIAL-SESSIONS.md for configuration, deployment and reconnect procedures.

## Production requirements

- Use a private Redis-compatible broker endpoint. Never expose it to browsers or public networks.
- Use TLS (rediss://) and authentication in production. Restrict API and worker network access with firewall rules and a dedicated Redis ACL identity.
- Configure Redis with save "" and appendonly no. Use maxmemory-policy noeviction so active credential sessions are not silently evicted under memory pressure; return an error when capacity is exhausted.
- The application checks CONFIG GET save, CONFIG GET appendonly and CONFIG GET maxmemory-policy before credential operations. Ensure the broker identity can perform these read-only checks or use an approved deployment wrapper that performs the same verification.
- Disable Redis snapshots, AOF, managed-service backups, persistence and disk-based failover for the credential broker. Disable host swap or use encrypted swap. Confirm the infrastructure provider does not persist volatile broker memory in backups or snapshots.
- Do not enable Redis command logging, request-body logging, tracing of Authorization headers, or diagnostics that capture provider keys.
- Apply strict provider-host egress allowlists, TLS certificate verification, timeouts, per-user/workspace quotas and abuse controls.
- Treat JavaScript strings and process memory honestly: the runtime cannot guarantee immediate zeroization of immutable strings. The guarantee is no application persistence, not cryptographic erasure from RAM.
- Keep Redis memory bounded and monitor capacity without logging values. On broker outage or capacity errors, fail closed; never fall back to PostgreSQL or browser storage.
- Provider credentials should be scoped to the provider connection and workspace. Workspace sharing permissions must be explicit; members must not be able to reveal or replace another member's credential.
- Explain that prompts and files sent to an AI provider are processed by that provider under its own terms and retention settings. BYOK protects the API credential from persistent K.E.Y. storage; it does not keep prompt content from the selected provider.

## Existing credential cutover

Migration 019_zero_persistence_provider_credentials.sql marks existing connected provider rows as needs_reconnect and removes the encrypted credential columns from the live PostgreSQL schema. This is destructive and all existing provider connections must be reconnected after deployment.

Dropping columns does not guarantee erasure from historical PostgreSQL backups, WAL archives, snapshots or provider-managed retention. If real API keys were ever connected under the previous vault implementation, users should rotate/revoke those keys in their provider consoles after the migration. Do not promise historical backup erasure without confirmation from the database provider.

## Provider-specific authorization reality

| Provider/API product | Official authentication position | K.E.Y. implementation decision |
| --- | --- | --- |
| OpenAI API | API keys and short-lived workload identity federation credentials are documented. This is not a general consumer ChatGPT-account OAuth grant. | Keep API-key BYOK. Consider workload identity federation only for eligible customer cloud identities and after a separate integration review. |
| Anthropic Claude Platform API | API keys and workload identity federation are supported. Claude Platform OAuth for linked billing is a separate beta product with eligibility and identity-provider requirements. | Keep API-key BYOK as the standard path. Evaluate linked-billing OAuth only after Anthropic approves K.E.Y.'s app and commercial use. |
| Google Gemini Developer API | The current generativelanguage.googleapis.com/v1beta integration uses an API key. Google Cloud's Gemini platform supports Application Default Credentials, which is a different Cloud/Vertex-style integration path. | Keep BYOK for the existing Gemini Developer API connector. Treat Google Cloud/Vertex AI as a distinct connector with its own project, region, IAM and billing setup. |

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
- Server-side token exchange; access and refresh tokens held only in an appropriately scoped short-lived credential session unless the provider explicitly requires a different user-approved persistence model.
- Minimal scopes, refresh-token rotation handling, revocation and disconnect behavior.
- No tokens in frontend storage, URLs after callback, logs or analytics.

Do not display a generic Connect account button for a provider until its official flow, API entitlement, terms and review requirements have been verified. Where OAuth is unavailable, use BYOK and explain the provider-session lifecycle.

## Data minimization

Prompts, task instructions, outputs and memory are separate sensitive data from provider credentials. They require their own retention, deletion, access-control and encryption-at-rest review. Database RLS is tenant isolation, not end-to-end encryption. K.E.Y. must not promise that it cannot access data that its orchestration service must process.
