# Reference project review and K.E.Y. adaptation plan

This document records a source-level review of the three agreed reference repositories. They are independent projects and remain references only. K.E.Y. does not import their applications, copy their full implementations, add them as submodules, or become dependent on their hosted services.

## License and provenance findings (repository-level review)

The current GitHub repository metadata and root license files report:

| Reference repository | Fork/source relationship | Root license reported | Initial interpretation |
|---|---|---|---|
| `parleenG/freellmapi` | Fork of `tashfeenahmed/freellmapi` | MIT | Source code may generally be reused commercially subject to MIT notice/permission terms. Review fork-specific changes and all dependencies before copying code. |
| `parleenG/OmniVoice` | Fork of `k2-fsa/OmniVoice` | Apache-2.0 | Source code may generally be reused commercially subject to Apache-2.0 conditions, including notices, license text, modification notices, and patent provisions. Model weights, datasets, and hosted demo assets are not cleared by the source license alone. |
| `parleenG/Handy` | Fork of `cjpais/Handy` | MIT | Source code may generally be reused commercially subject to MIT notice/permission terms. Bundled or downloaded speech models and third-party dependencies require their own license review. |

Important qualifications:
- This is a preliminary repository-level review, not a legal opinion or a complete dependency/model SBOM.
- A repository's SPDX label and root LICENSE do not automatically license every model checkpoint, dataset, logo, audio sample, font, asset, submodule, generated file, or third-party dependency in that repository.
- The FreeLLMAPI fork's GitHub description says "Personal experimentation only". That description is not itself a substitute for the MIT LICENSE, but it is a provenance/intent signal. K.E.Y. will not copy fork-specific additions or rely on the hosted FreeLLMAPI service until the fork diff, service terms, and upstream provenance have been reviewed. The current K.E.Y. work uses no FreeLLMAPI source code or hosted service.
- The reference repositories are currently used for architectural study only. No source files, model weights, datasets, or assets from them have been copied into K.E.Y.
- Before shipping copied source code, preserve the applicable LICENSE and copyright notices, record modifications, include Apache NOTICE files where applicable, and scan transitive dependencies. For a distributed product, publish an accurate third-party notices page and generate an SBOM from the actual build artifacts.
- AGPL, GPL, BSL, Elastic License, non-commercial, research-only, and custom model licenses must be evaluated individually. Do not assume every license in those families has the same effect or that one component automatically relicenses the whole application. Escalate unclear cases to qualified counsel before commercial release.

## 1. FreeLLMAPI — provider integration and routing patterns

Reference: https://github.com/parleenG/freellmapi

The repository presents a unified OpenAI-compatible API across multiple configured providers, with a model catalog, provider-aware routing, rate-limit awareness, fallback, and encrypted key storage. Its README also describes a hosted/live catalog and aggregated free-tier capacity.

Useful K.E.Y. adaptations:
- Keep provider-specific transport adapters behind a consistent internal execution contract.
- Treat provider health, rate limits, latency, and supported capabilities as routing signals.
- Make fallback explicit and auditable: record the selected provider/model, why a route was rejected, and the final route actually used.
- Keep model discovery separate from task execution so catalog changes cannot silently alter a running task.
- Support custom OpenAI-compatible endpoints only through explicit user configuration and strict endpoint validation.

Non-goals and safeguards:
- K.E.Y. remains BYOK. It must never pool users' credentials, proxy one user's provider quota to another user, or promise third-party free-tier capacity.
- Do not depend on FreeLLMAPI's hosted service, live catalog, or quota aggregation.
- A user's configured connection must remain scoped to that user's workspace. Never silently switch to an unconnected provider or a platform-owned key.
- Provider fallback must respect the user's budget, task constraints, data policy, and model attribution.

License note: the reviewed FreeLLMAPI fork reports MIT. This does not grant rights to third-party provider APIs, model weights, trademarks, or hosted catalog data. K.E.Y. is adapting architectural ideas, not copying its code.

## 2. OmniVoice — optional spoken output

Reference: https://github.com/parleenG/OmniVoice

OmniVoice is a Python/PyTorch multilingual text-to-speech project with voice design and voice-cloning features. Its repository license is Apache-2.0.

Potential K.E.Y. use:
- Add spoken summaries or read-aloud output as an optional accessibility feature after core orchestration is stable.
- Keep text as the canonical result and let users play, pause, and download generated speech separately.
- Make voice, language, and processing location explicit; do not imply speech is generated locally when a remote service is used.

Do not adopt the full Python/PyTorch stack in the browser frontend. Before any deployment, separately verify the license and terms for model weights, training data, datasets, checkpoints, and each dependency; the source-code license alone does not establish those rights. Voice cloning must require documented consent from the voice owner, clear disclosure, and anti-impersonation safeguards. No voice-cloning feature is included in this milestone.

## 3. Handy — optional speech input

Reference: https://github.com/parleenG/Handy

Handy is a local-first desktop speech-to-text application. Its repository is MIT-licensed and uses native desktop capabilities for microphone capture, global shortcuts, local model execution, and pasting text into other applications.

Potential K.E.Y. use:
- Borrow the privacy-first interaction principle: show a clear recording state, provide an editable transcript, and submit only after user confirmation.
- Prefer local transcription when a supported browser/runtime implementation is available and clearly indicate when audio leaves the device.
- Provide a manual text-entry fallback and never make microphone permission mandatory.

Platform boundary:
- Handy's global hotkeys, system-wide paste, native audio pipeline, and Tauri/Rust integration are desktop-specific. They cannot be transplanted directly into a normal browser application.
- A browser implementation would need explicit microphone permission and a separate, browser-compatible transcription engine. Local processing claims must be verified on each supported platform.

## Current implementation from this review

- The existing K.E.Y. frontend catalog already contains xAI and Perplexity entries, but the secure backend provider allowlist and task executor did not support them. The Perplexity integration uses its documented Gateway model-list and chat-completions routes, rather than assuming the legacy Sonar endpoint is interchangeable with the Gateway.
- This milestone adds their fixed provider endpoints to the secure provider-connection allowlist and enables their OpenAI-compatible task execution path. Perplexity model discovery uses `/router/v1/models`, and execution uses `/router/v1/chat/completions`.
- Regression tests cover endpoint selection, workspace-scoped credential decryption, returned provider/model attribution, and secret non-disclosure.
- The existing K.E.Y. implementation uses Perplexity's Router/Gateway model-list and chat-completions routes; those route names and account eligibility are product-version sensitive. Mocked regression tests prove only request construction and response handling, not live account access. Before enabling this integration broadly, verify the current official Perplexity API documentation, account entitlement, model catalogue, terms, and pricing. Treat unavailable or preview-restricted access as unavailable; do not promise universal access.
- No external reference repository code, models, datasets, hosted service, or provider credentials are bundled or called by this change.

## Future sequence

1. Complete provider capability/health/latency telemetry and policy-aware routing.
2. Add safe cross-connection fallback only after explicit task-level eligibility, budget checks, idempotency review, and audit events are designed and tested.
3. Evaluate browser-compatible, privacy-transparent speech input.
4. Evaluate optional TTS after model/data/dependency licensing and deployment requirements are resolved.
