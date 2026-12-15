ALTER TABLE public.account_consents
  DROP CONSTRAINT IF EXISTS account_consents_document_type_check;

ALTER TABLE public.account_consents
  ADD CONSTRAINT account_consents_document_type_check
  CHECK (document_type IN (
    'terms_and_privacy_bundle',
    'marketing_communications',
    'optional_telemetry'
  ));

GRANT SELECT ON public.account_consents TO key_app_runtime;
