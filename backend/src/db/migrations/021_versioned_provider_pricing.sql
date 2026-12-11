-- Immutable, versioned provider pricing catalogue. Empty by design until rates
-- are independently verified and reviewed; absent rows always mean unknown price.
CREATE TABLE public.provider_model_pricing (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK (provider IN (
    'openai','anthropic','gemini','deepseek','groq','mistral','openrouter','xai','perplexity'
  )),
  model_id text NOT NULL CHECK (length(model_id) BETWEEN 1 AND 200),
  currency char(3) NOT NULL DEFAULT 'USD' CHECK (currency='USD'),
  input_usd_per_million numeric(24,12) NOT NULL CHECK (input_usd_per_million>=0),
  output_usd_per_million numeric(24,12) NOT NULL CHECK (output_usd_per_million>=0),
  cached_input_usd_per_million numeric(24,12) CHECK (cached_input_usd_per_million IS NULL OR cached_input_usd_per_million>=0),
  cache_creation_usd_per_million numeric(24,12) CHECK (cache_creation_usd_per_million IS NULL OR cache_creation_usd_per_million>=0),
  reasoning_output_usd_per_million numeric(24,12) CHECK (reasoning_output_usd_per_million IS NULL OR reasoning_output_usd_per_million>=0),
  effective_from timestamptz NOT NULL,
  effective_to timestamptz,
  source_url text NOT NULL CHECK (source_url ~ '^https://'),
  source_note text NOT NULL CHECK (length(source_note) BETWEEN 1 AND 1000),
  verified_at timestamptz NOT NULL,
  catalogue_version text NOT NULL CHECK (length(catalogue_version) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (effective_to IS NULL OR effective_to>effective_from),
  UNIQUE(provider,model_id,effective_from)
);
CREATE INDEX provider_model_pricing_lookup_idx
  ON public.provider_model_pricing(provider,model_id,effective_from DESC,effective_to);
REVOKE ALL ON TABLE public.provider_model_pricing FROM PUBLIC;
GRANT SELECT ON TABLE public.provider_model_pricing TO key_app_runtime,key_worker;

ALTER TABLE public.provider_usage_events
  ADD COLUMN pricing_status text NOT NULL DEFAULT 'unavailable'
    CHECK (pricing_status IN ('priced','unavailable')),
  ADD COLUMN pricing_rate_id uuid REFERENCES public.provider_model_pricing(id) ON DELETE RESTRICT,
  ADD COLUMN pricing_currency char(3),
  ADD COLUMN estimated_cost numeric(24,12),
  ADD COLUMN pricing_snapshot jsonb,
  ADD COLUMN priced_at timestamptz,
  ADD CONSTRAINT provider_usage_events_pricing_consistency CHECK (
    (pricing_status='priced' AND pricing_rate_id IS NOT NULL AND pricing_currency='USD'
      AND estimated_cost IS NOT NULL AND estimated_cost>=0 AND pricing_snapshot IS NOT NULL AND priced_at IS NOT NULL)
    OR
    (pricing_status='unavailable' AND pricing_rate_id IS NULL AND pricing_currency IS NULL
      AND estimated_cost IS NULL AND pricing_snapshot IS NULL AND priced_at IS NULL)
  );
