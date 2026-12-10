# Server-side provider credential vault

Provider credentials are encrypted before database insertion with envelope encryption:
- A random 256-bit data-encryption key is generated per credential.
- The API key is encrypted with AES-256-GCM using that data key and a fresh 96-bit nonce.
- The data key is wrapped with a separate 256-bit master key.
- PostgreSQL stores ciphertext, nonce, wrapped data key and key version only. Plaintext credentials are never returned by the provider API.
- Credential replacement generates a fresh data key; disable and delete are explicit audited actions.

Configure KEY_VAULT_MASTER_KEY as a base64url-encoded 32-byte key from a secrets manager. KEY_VAULT_KEY_VERSION defaults to env-v1. Never commit the key or store it in the same database as wrapped credentials. The current environment-key wrapper is a foundation; production should use a managed KMS/HSM and a tested rotation process.

Supported cloud provider IDs in this vault: openai, anthropic, gemini, deepseek, groq, mistral and openrouter. Local/Ollama connections and arbitrary custom base URLs are intentionally not accepted by this endpoint yet; they need a separate secure local-runtime/SSRF design.

Provider records are workspace-scoped under PostgreSQL RLS. Workspace owners/admins and the connection owner may manage credentials. Other members may list safe connection metadata only. The list response never contains encrypted credential fields.

Stored credentials are not yet used to make provider requests. Validation, model discovery and server-side chat proxying are a separate implementation step; a newly saved credential is marked needs_reconnect until it is actually validated.
