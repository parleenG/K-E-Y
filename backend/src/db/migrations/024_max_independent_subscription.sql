-- MAX is an account-level add-on. It is intentionally independent from workspaces.plan_code.
-- No payment provider is activated by this schema migration.
CREATE TABLE public.max_subscriptions (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  plan_code text NOT NULL DEFAULT 'free' CHECK (plan_code IN ('free','pro')),
  subscription_status text NOT NULL DEFAULT 'inactive'
    CHECK (subscription_status IN ('inactive','active','trialing','past_due','canceled')),
  billing_provider text,
  billing_customer_id text,
  billing_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (plan_code = 'free' AND subscription_status IN ('inactive','canceled'))
    OR plan_code = 'pro'
  ),
  CHECK (
    (billing_provider IS NULL AND billing_customer_id IS NULL AND billing_subscription_id IS NULL)
    OR (billing_provider IS NOT NULL AND billing_customer_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX max_subscriptions_provider_subscription_unique
  ON public.max_subscriptions (billing_provider,billing_subscription_id)
  WHERE billing_provider IS NOT NULL AND billing_subscription_id IS NOT NULL;
CREATE INDEX max_subscriptions_active_idx
  ON public.max_subscriptions (subscription_status,current_period_end)
  WHERE plan_code = 'pro';

ALTER TABLE public.max_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.max_subscriptions FORCE ROW LEVEL SECURITY;

CREATE POLICY max_subscriptions_self_access
  ON public.max_subscriptions
  FOR ALL TO key_app_runtime
  USING (user_id = NULLIF(current_setting('key.user_id',true),'')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('key.user_id',true),'')::uuid);

REVOKE ALL ON TABLE public.max_subscriptions FROM PUBLIC;
DO $roles$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.max_subscriptions FROM %I',role_name);
    END IF;
  END LOOP;
END
$roles$;

GRANT SELECT,INSERT,UPDATE ON TABLE public.max_subscriptions TO key_app_runtime;
