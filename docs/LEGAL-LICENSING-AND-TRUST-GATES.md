# K.E.Y. legal, licensing and user-trust release gates

This checklist is an engineering control, not legal advice, a legal opinion, or a guarantee against claims. No process can promise zero legal risk. Before public commercial release, have qualified counsel review the product, jurisdictions, provider contracts, and unresolved licence questions.

## 1. Product and source-code provenance

- [ ] Maintain a provenance register for every source file, copied snippet, generated asset, design asset, font, icon set, dataset, model, and bundled binary.
- [ ] Record origin URL, author/copyright holder where known, exact version or commit, licence identifier, retrieval date, modifications, and required notices.
- [ ] Prefer independently written K.E.Y. implementations for core orchestration, routing, credential handling, task execution, and UI.
- [ ] Keep reference repositories as research-only unless a specific reuse request receives technical, security, provenance, and licence review.
- [ ] Do not assume a repository's root licence covers its models, weights, datasets, submodules, logos, sample audio, fonts, generated assets, or dependencies.
- [ ] Preserve MIT/BSD notices and Apache-2.0 licence/NOTICE/modification requirements whenever applicable code is intentionally reused.
- [ ] Escalate AGPL, GPL, SSPL, BSL, Elastic, non-commercial, research-only, source-available, and custom model terms for case-specific legal review before integration or distribution.

## 2. Dependency and model inventory

- [ ] Generate an SBOM from the exact release dependency lockfiles/build inputs.
- [ ] Review direct and transitive dependency licences; do not infer compliance from package names or a single repository licence.
- [ ] Record model provider, model ID/version, model card, weights licence, dataset restrictions, acceptable-use policy, commercial-use rights, attribution and redistribution terms.
- [ ] Re-check model and dependency terms when versions change; retain the reviewed version and evidence.
- [ ] Publish accurate third-party notices for distributed builds and keep an internal copy of the SBOM with each release.

## 3. Provider and API terms

- [ ] Use official APIs and documented authentication methods only.
- [ ] Review each provider's current terms, acceptable-use policy, rate limits, billing, data retention, regional restrictions, branding rules and commercial-use permissions.
- [ ] Never pool, resell, transfer, or expose one user's provider quota or credentials to another user.
- [ ] Never automate consumer account login or imply a consumer subscription grants API access.
- [ ] Verify account-tier or preview eligibility before enabling a provider integration for general users.
- [ ] Keep provider fallback restricted to connections the workspace owner has explicitly connected and authorised.

## 4. User privacy, security and trust

- [ ] Keep provider credentials encrypted server-side; redact secrets from logs, traces, analytics and error responses.
- [ ] Enforce workspace isolation, least privilege, secure session handling, CSRF/origin controls, rate limits and monitored outbound network policy.
- [ ] Explain which prompts, files, memory and outputs are sent to each selected provider and link to that provider's data terms.
- [ ] Document retention, export and deletion behavior, including backups and audit records.
- [ ] Show actual provider/model attribution, reported versus estimated token usage, estimated versus unknown cost, and real verification status.
- [ ] Do not claim local processing, end-to-end encryption, zero retention, guaranteed budgets, or independent verification unless technically demonstrated.
- [ ] Provide abuse reporting, account security, incident response and vulnerability disclosure procedures before launch.

## 5. Brand, content and commercial readiness

- [ ] Conduct trademark clearance for K.E.Y., product names, logos and domains in target markets before launch.
- [ ] Use only assets with documented rights; do not imitate another product's distinctive branding or imply affiliation.
- [ ] Prepare Terms of Service, Privacy Policy, acceptable-use policy, provider disclosures and support/contact process with counsel.
- [ ] Review consumer protection, privacy, data transfer, tax, export, accessibility and age-related obligations in launch jurisdictions.
- [ ] Maintain a release record linking commit, CI result, SBOM, third-party notices, security review and legal sign-off.

## 6. Release decision

A release must be blocked when any shipped component has unknown provenance, unclear commercial rights, unresolved restrictive licence terms, unreviewed model/data rights, unapproved provider access, or an unmitigated critical security issue. Record accepted residual risks with an owner and review date; do not silently waive them.
