-- Reserve multiple provider-usage route indexes for bounded compound agent-team calls.
-- Each internal team model call is still recorded separately; prompts and outputs are never stored here.
ALTER TABLE public.provider_usage_events
  DROP CONSTRAINT IF EXISTS provider_usage_events_route_index_check;

ALTER TABLE public.provider_usage_events
  ADD CONSTRAINT provider_usage_events_route_index_check
  CHECK (route_index BETWEEN 0 AND 63);
