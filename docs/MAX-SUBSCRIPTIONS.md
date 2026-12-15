# MAX subscriptions

MAX is an optional account-level add-on inside K.E.Y. It shares the user's K.E.Y. login but has its own subscription record and entitlement. It is not part of the K.E.Y. provider-integration pricing table.

## Product rules

- Every account starts with **MAX Free**.
- **MAX Pro** is an optional monthly subscription. The launch price has not been approved. Do not display a price or enable checkout until an explicit price and currency are configured.
- MAX Pro can be purchased independently of the K.E.Y. workspace plan. K.E.Y. Free + MAX Pro and K.E.Y. Pro + MAX Free are both valid combinations.
- K.E.Y. plan changes must never change the MAX subscription. MAX cancellation or expiry must never change the K.E.Y. plan.
- One account has one MAX subscription entitlement, shared across that account's workspaces. Workspace data remains member-scoped.
- A client-side flag can never grant MAX Pro. Only a verified server-side subscription record with an active/trialing status and a future billing-period end grants Pro access.
- Downgrades and cancellations preserve the K.E.Y. account and all workspace data.

## In-app experience

MAX displays the current MAX plan in its own settings. When a Free user selects a Pro feature, MAX opens a contextual upgrade panel with the feature explanation. Pricing remains undisclosed until approved. The panel makes clear that MAX Pro is independent of K.E.Y. pricing.

The checkout button calls the MAX-specific checkout endpoint. The user never needs to visit K.E.Y. Plans & Billing to purchase MAX Pro.

## Backend model

`public.max_subscriptions` is keyed by `user_id`, not `workspace_id` and not `workspaces.plan_code`. It stores the plan, billing status, provider references, billing period and cancellation-at-period-end state. Row-level security restricts the application role to the signed-in user.

`GET /api/v1/max/subscription` returns the user's public entitlement and includes a product price only after one is explicitly configured. It never returns billing provider identifiers.

`POST /api/v1/max/subscription/checkout` delegates to an injected server-side billing adapter. The client cannot choose a plan, amount, currency, interval, user ID or return URL.

MAX workspace indexing endpoints enforce the Pro entitlement on the server. The companion also gates MAX Pro-only actions in the UI for a clear upgrade experience.

## Billing integration status

The subscription schema, entitlement checks, in-companion plan display and checkout contract are implemented. **No payment provider is configured and no charge can be taken yet.** Until a reviewed billing adapter and verified webhook lifecycle are connected, the checkout endpoint fails closed with `MAX_BILLING_NOT_CONFIGURED`.

A production billing integration must:
1. Create checkout sessions server-side using the explicitly configured and approved product price.
2. Verify webhook signatures and event timestamps.
3. Process events idempotently.
4. Update subscription state only from verified provider events.
5. Handle renewals, payment failures, refunds, cancellation and period-end expiry.
6. Keep the MAX entitlement separate from K.E.Y. workspace plan changes.

Do not activate billing or apply this migration to the live database without a separate deployment review.

## Current MAX Pro feature boundary

The entitlement gates workspace analysis, metadata indexing, Watchtower, token usage reports and opt-in six-hour background monitoring. The worker stores evidence-backed summaries for display inside MAX. Push notifications and proactive delivery outside the MAX interface are not implemented.
