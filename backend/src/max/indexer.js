import { createHash } from 'node:crypto';

export const MAX_INDEX_SOURCE_LIMIT = 500;
const SOURCES = ['projects','agents','runs','tasks','builds','chatSessions','events','providers'];

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
  return value;
}

function hashSnapshot(snapshot) {
  return createHash('sha256').update(JSON.stringify(stable(snapshot))).digest('hex');
}

function indexChanges(previous, current) {
  const changes = {};
  for (const source of SOURCES) {
    const before = new Map((previous?.[source] || []).map((item) => [String(item.id), item]));
    const after = new Map((current[source] || []).map((item) => [String(item.id), item]));
    const added = [], updated = [], removed = [];
    for (const [id, item] of after) {
      if (!before.has(id)) added.push(id);
      else if (JSON.stringify(stable(before.get(id))) !== JSON.stringify(stable(item))) updated.push(id);
    }
    for (const id of before.keys()) if (!after.has(id)) removed.push(id);
    changes[source] = { added: added.length, updated: updated.length, removed: removed.length,
      addedIds: added.slice(0, 20), updatedIds: updated.slice(0, 20), removedIds: removed.slice(0, 20) };
  }
  return changes;
}

function summarize(snapshot) {
  return Object.fromEntries(SOURCES.map((source) => [source, (snapshot[source] || []).length]));
}

function latestTimestamp(items, field = 'updatedAt') {
  return items.reduce((latest, item) => {
    const value = item[field] || item.createdAt;
    return value && (!latest || Date.parse(value) > Date.parse(latest)) ? value : latest;
  }, null);
}

export async function indexWorkspaceMetadata(db, { workspaceId, userId } = {}) {
  const previousResult = await db.query(
    'SELECT snapshot FROM public.max_workspace_indexes WHERE workspace_id=$1 AND indexed_by=$2 FOR UPDATE',
    [workspaceId, userId]
  );
  const previous = previousResult.rows[0]?.snapshot || null;
  const queries = [
    ['projects', 'SELECT id,name,created_at,updated_at FROM public.projects WHERE workspace_id=$1 ORDER BY updated_at DESC,id LIMIT $2'],
    ['agents', 'SELECT id,project_id,name,role,model_id,status,updated_at FROM public.agents WHERE workspace_id=$1 ORDER BY updated_at DESC,id LIMIT $2'],
    ['runs', 'SELECT id,project_id,status,created_at,updated_at,started_at,completed_at FROM public.runs WHERE workspace_id=$1 ORDER BY updated_at DESC,id LIMIT $2'],
    ['tasks', 'SELECT t.id,t.run_id,t.task_key,t.status,t.assigned_agent_id,t.attempt_count,t.updated_at FROM public.run_tasks t JOIN public.runs r ON r.workspace_id=t.workspace_id AND r.id=t.run_id WHERE t.workspace_id=$1 ORDER BY t.updated_at DESC,t.id LIMIT $2'],
    ['builds', 'SELECT id,project_id,status,current_version,created_at,updated_at FROM public.build_artifacts WHERE workspace_id=$1 ORDER BY updated_at DESC,id LIMIT $2'],
    ['chatSessions', 'SELECT id,project_id,created_at,updated_at FROM public.chat_sessions WHERE workspace_id=$1 ORDER BY updated_at DESC,id LIMIT $2'],
    ['events', 'SELECT id,run_id,task_id,event_type,created_at FROM public.run_events WHERE workspace_id=$1 ORDER BY id DESC LIMIT $2'],
    ['providers', 'SELECT id,provider,status,created_at,updated_at FROM public.provider_connections WHERE workspace_id=$1 ORDER BY updated_at DESC,id LIMIT $2']
  ];
  const fieldMap = {
    projects: ['id','name','createdAt','updatedAt'],
    agents: ['id','projectId','name','role','modelId','status','updatedAt'],
    runs: ['id','projectId','status','createdAt','updatedAt','startedAt','completedAt'],
    tasks: ['id','runId','taskKey','status','assignedAgentId','attemptCount','updatedAt'],
    builds: ['id','projectId','status','currentVersion','createdAt','updatedAt'],
    chatSessions: ['id','projectId','createdAt','updatedAt'],
    events: ['id','runId','taskId','eventType','createdAt'],
    providers: ['id','provider','status','createdAt','updatedAt']
  };
  const snapshot = {};
  for (const [source, sql] of queries) {
    const found = await db.query(sql, [workspaceId, MAX_INDEX_SOURCE_LIMIT]);
    snapshot[source] = found.rows.map((row) => {
      const item = {};
      for (const field of fieldMap[source]) {
        const column = field.replace(/[A-Z]/g, (char) => '_' + char.toLowerCase());
        const value = row[column];
        if (value !== undefined) item[field] = value instanceof Date ? value.toISOString() : value;
      }
      return item;
    });
  }
  const changes = indexChanges(previous, snapshot);
  const indexedItems = SOURCES.reduce((sum, source) => sum + snapshot[source].length, 0);
  const contentHash = hashSnapshot(snapshot);
  const sourceWatermarks = Object.fromEntries(SOURCES.map((source) => [
    source, latestTimestamp(snapshot[source], source === 'events' ? 'createdAt' : 'updatedAt')
  ]));
  const saved = await db.query(
    `INSERT INTO public.max_workspace_indexes(workspace_id,indexed_by,snapshot,content_hash,indexed_items,source_watermarks,last_indexed_at,updated_at)
     VALUES($1,$2,$3::jsonb,$4,$5,$6::jsonb,now(),now())
     ON CONFLICT(workspace_id,indexed_by) DO UPDATE SET snapshot=EXCLUDED.snapshot,
       content_hash=EXCLUDED.content_hash,indexed_items=EXCLUDED.indexed_items,
       source_watermarks=EXCLUDED.source_watermarks,last_indexed_at=now(),updated_at=now()
     RETURNING content_hash,indexed_items,source_watermarks,last_indexed_at`,
    [workspaceId, userId, JSON.stringify(snapshot), contentHash, indexedItems, JSON.stringify(sourceWatermarks)]
  );
  const row = saved.rows[0];
  return {
    workspaceId, snapshot, contentHash: row.content_hash, indexedItems: row.indexed_items,
    sourceWatermarks: row.source_watermarks, lastIndexedAt: row.last_indexed_at,
    counts: summarize(snapshot), changes,
    changeTotals: Object.values(changes).reduce((total, item) => ({
      added: total.added + item.added, updated: total.updated + item.updated, removed: total.removed + item.removed
    }), { added: 0, updated: 0, removed: 0 }),
    windowLimit: MAX_INDEX_SOURCE_LIMIT,
    completeWithinWindow: Object.values(snapshot).filter(Array.isArray).every((items) => items.length < MAX_INDEX_SOURCE_LIMIT)
  };
}
