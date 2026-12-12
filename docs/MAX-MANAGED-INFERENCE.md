# MAX managed intelligence runtime

## Product boundary

MAX's conversational reasoning service is independent from customer BYOK integrations. It uses a platform-owned inference endpoint and secret configured only on the K.E.Y. server. It does not select, borrow, proxy, or consume a user's connected provider accounts or quotas.

MAX remains the guide and analyst. It can explain, summarize and recommend. It cannot claim to execute builds, change settings, connect providers, retry tasks or modify workspace state; those actions belong to the Orchestrator.

## Runtime

- Adapter: `backend/src/max/inference.js`
- API: `POST /api/v1/max/chat`
- Protocol: server-configured OpenAI-compatible `/chat/completions` endpoint.
- Server-only configuration: `KEY_MAX_INFERENCE_BASE_URL`, `KEY_MAX_INFERENCE_API_KEY`, `KEY_MAX_INFERENCE_MODEL`.
- Production endpoints must use HTTPS. Plain HTTP is accepted only for localhost development.
- The client can submit only recent user/assistant text. System messages, model, endpoint, provider key, output token limit and return URL cannot be selected by the client.
- Maximum 12 messages, 4,000 characters per message, 12,000 characters total, 600 output tokens by default (bounded to 1,200), 25-second timeout and 128 KiB upstream response limit.
- Requests are authenticated, same-origin checked and limited to 20 per user/IP per minute.

The frontend keeps deterministic fast paths for navigation and structured workspace reports. General questions are sent to the managed MAX endpoint. If the server-side endpoint is not configured, the API returns `MAX_INFERENCE_NOT_CONFIGURED`; MAX answers a limited set of known K.E.Y. product questions from a deterministic local help catalogue, while unsupported questions clearly explain that managed reasoning is unavailable. It never silently falls back to a user's BYOK key.

## Activation status

The adapter, API, request validation, rate limit, frontend integration and tests are implemented. **No managed model provider, endpoint, model or platform API credential has been selected or configured.** Therefore no external inference request or paid model usage is active yet.

Before activation, select the managed provider/model, configure platform-owned secrets, establish the provider's privacy and data-processing terms, and disclose that conversation messages are processed by the managed service. Do not put the platform secret in frontend code, database rows, logs or customer provider connections.

## Data boundary

By default, the chat endpoint sends only the recent MAX conversation messages. Workspace metadata is not attached unless a MAX Pro user explicitly enables **Workspace context in MAX chats** in Companion settings. The preference is off by default and can be switched off again at any time. Workspace context never includes task instructions, provider credentials, chat contents, generated source or usage ledger rows. Workspace analysis remains a separate evidence-based workflow.

## Workspace-aware MAX Pro conversations

Workspace context is disabled by default. A MAX Pro user must explicitly enable the persistent companion setting before the client requests workspace context; turning it off immediately returns MAX to ordinary conversation-only requests.

When the authenticated MAX Pro client requests workspace context, the chat API loads the selected workspace metadata index inside a workspace-scoped database transaction. The browser may identify the active workspace, but the server resolves that ID against the authenticated session's membership list before reading it; arbitrary workspace IDs are rejected. If no active workspace is available, the request fails clearly instead of silently answering without workspace context. Subscription entitlement is checked server-side before reading the index.

The inference request may include a compact allowlisted summary of project names, agent roles/status/model IDs, recent run/task metadata, build status/version and provider connection status. Chat-session rows, event contents, prompts, task instructions, provider credentials, usage-ledger rows and generated source are not included. Context is bounded to a small recent sample and carries the index timestamp and 500-record coverage caveat. If no index exists, MAX is explicitly told that workspace-specific claims cannot be made and the API reports `not-indexed`.

MAX Free conversations remain independent of workspace index data. MAX Pro workspace context is opt-in, read-only and never triggers indexing, retries, builds or other mutations.


## Readiness status

The authenticated endpoint `GET /api/v1/max/chat/status` returns only whether the independent managed inference adapter is configured. It does not return the model identifier, endpoint, API key, or any provider credentials. MAX's companion UI uses this status to distinguish an unconfigured managed service from ordinary workspace guidance and report functionality. It never falls back to customer BYOK credentials.
