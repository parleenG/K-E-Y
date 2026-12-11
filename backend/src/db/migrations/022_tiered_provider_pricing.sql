-- Add token-volume tiers and explicit reasoning-token billing semantics.
-- input_tokens_max is exclusive; NULL means no upper bound.
ALTER TABLE public.provider_model_pricing
  ADD COLUMN input_tokens_min bigint NOT NULL DEFAULT 0
    CHECK (input_tokens_min >= 0),
  ADD COLUMN input_tokens_max bigint,
  ADD COLUMN reasoning_output_included_in_output boolean NOT NULL DEFAULT false,
  ADD COLUMN cached_input_must_be_zero boolean NOT NULL DEFAULT false,
  ADD COLUMN reasoning_output_additive boolean NOT NULL DEFAULT false,
  ADD COLUMN provider_total_must_equal_usage boolean NOT NULL DEFAULT false,
  DROP CONSTRAINT IF EXISTS provider_model_pricing_provider_model_id_effective_from_key;

ALTER TABLE public.provider_model_pricing
  ADD CONSTRAINT provider_model_pricing_input_token_range_check
    CHECK (input_tokens_max IS NULL OR input_tokens_max > input_tokens_min);

CREATE UNIQUE INDEX provider_model_pricing_version_tier_unique
  ON public.provider_model_pricing(provider,model_id,effective_from,input_tokens_min);

-- Google Standard paid-tier text rates verified against the official pricing page
-- on 2026-12-12. The provider page does not publish an effective-from date, so
-- this catalogue begins tracking the observed rates on the verification date.
-- Estimates exclude free-tier credits, audio-specific rates, batch/flex/priority
-- tiers, grounding/tool charges, cached-input charges, cache storage, and other
-- non-token fees. Gemini output rates include thinking tokens; they are not
-- charged a second time. Positive cached-input usage remains unpriced until the
-- full cache billing dimensions can be represented.
INSERT INTO public.provider_model_pricing (
  provider,model_id,input_usd_per_million,output_usd_per_million,
  cached_input_usd_per_million,cache_creation_usd_per_million,reasoning_output_usd_per_million,
  effective_from,effective_to,source_url,source_note,verified_at,catalogue_version,
  input_tokens_min,input_tokens_max,reasoning_output_included_in_output,cached_input_must_be_zero,
  reasoning_output_additive,provider_total_must_equal_usage
) VALUES
(
  'gemini','gemini-2.5-pro',1.25,10.00,NULL,NULL,10.00,
  '2026-12-12 00:00:00+00',NULL,'https://ai.google.dev/gemini-api/docs/pricing',
  'Google Standard paid-tier text rates verified 2026-12-12. Applies to prompts <=200K tokens. Thinking tokens are reported separately and charged at the same output rate. Positive cached-input usage is unpriced; cache storage, audio, grounding/tools, batch/flex/priority, free-tier credits and non-token fees are excluded. Estimate, not provider invoice.',
  '2026-12-12 00:00:00+00','2026-12-12-google-standard-v1',0,200001,false,true,true,true
),
(
  'gemini','gemini-2.5-pro',2.50,15.00,NULL,NULL,15.00,
  '2026-12-12 00:00:00+00',NULL,'https://ai.google.dev/gemini-api/docs/pricing',
  'Google Standard paid-tier text rates verified 2026-12-12. Applies to prompts >200K tokens. Thinking tokens are reported separately and charged at the same output rate. Positive cached-input usage is unpriced; cache storage, audio, grounding/tools, batch/flex/priority, free-tier credits and non-token fees are excluded. Estimate, not provider invoice.',
  '2026-12-12 00:00:00+00','2026-12-12-google-standard-v1',200001,NULL,false,true,true,true
),
(
  'gemini','gemini-2.5-flash-lite',0.10,0.40,NULL,NULL,NULL,
  '2026-12-12 00:00:00+00',NULL,'https://ai.google.dev/gemini-api/docs/pricing',
  'Google Standard paid-tier text rates verified 2026-12-12. Thinking tokens are reported separately and charged at the same output rate. Positive cached-input usage is unpriced; cache storage, audio, grounding/tools, batch/flex/priority, free-tier credits and non-token fees are excluded. Estimate, not provider invoice.',
  '2026-12-12 00:00:00+00','2026-12-12-google-standard-v1',0,NULL,true,true
)
ON CONFLICT (provider,model_id,effective_from,input_tokens_min) DO NOTHING;
