# API transport-security baseline

This is a narrow hardening layer, not a complete BYOK implementation.

## Credential-bearing requests

- The frontend currently references the `x-byok-key` header for provider-key operations.
- Production rejects that header over plain HTTP with `426 HTTPS_REQUIRED`.
- Plain HTTP is allowed only for a loopback connection in non-production environments.
- Responses to requests containing the header use `Cache-Control: no-store`.
- The API does not echo credential headers or include raw error messages in server logs.
- Request IDs are returned as `X-Request-Id` and in structured API errors to support safe diagnostics.

## Remaining work

This middleware does not validate provider keys, store credentials, authenticate users, authorize tenants, or proxy model requests. Those features must be implemented separately. Production deployment must terminate TLS correctly and configure trusted proxies deliberately; do not enable `TRUST_PROXY` without documenting the exact proxy topology.
