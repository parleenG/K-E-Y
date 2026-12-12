-- Persist MAX monitoring alert preferences and report-specific acknowledgement state.
-- Acknowledgement is tied to the exact report hash; every newly generated report
-- naturally becomes unacknowledged without deleting the previous review record.
ALTER TABLE public.max_monitoring_jobs
  ADD COLUMN notifications_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN last_findings_hash text,
  ADD COLUMN acknowledged_report_hash text,
  ADD COLUMN acknowledged_at timestamptz;

ALTER TABLE public.max_monitoring_jobs
  ADD CONSTRAINT max_monitoring_findings_hash_format
    CHECK (last_findings_hash IS NULL OR last_findings_hash ~ '^[a-f0-9]{64}$'),
  ADD CONSTRAINT max_monitoring_acknowledged_hash_format
    CHECK (acknowledged_report_hash IS NULL OR acknowledged_report_hash ~ '^[a-f0-9]{64}$');


-- The worker may update the report fingerprint but cannot read reports or alert preferences.
GRANT UPDATE (last_findings_hash) ON TABLE public.max_monitoring_jobs TO key_worker;

COMMENT ON COLUMN public.max_monitoring_jobs.notifications_enabled IS
  'Controls in-app MAX alert visibility; does not pause scheduled monitoring.';
COMMENT ON COLUMN public.max_monitoring_jobs.last_findings_hash IS
  'SHA-256 of the exact persisted findings report.';
COMMENT ON COLUMN public.max_monitoring_jobs.acknowledged_report_hash IS
  'SHA-256 of the report explicitly acknowledged by the workspace member.';
