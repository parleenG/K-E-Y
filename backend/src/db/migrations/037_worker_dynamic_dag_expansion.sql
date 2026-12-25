-- Allow the isolated worker to expand a validated objective plan into its run DAG.
-- Inserts remain workspace/run scoped by composite foreign keys and worker-only role access.
GRANT SELECT ON agents TO key_worker;\nGRANT INSERT ON run_tasks,run_task_dependencies TO key_worker;
