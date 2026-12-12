import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withWorkspaceTransaction } from '../db/pool.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function apiError(status,code,message){const error=new Error(message);error.status=status;error.code=code;return error;}
function asyncRoute(fn){return(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);}
function validateWorkspace(value){if(typeof value!=='string'||!UUID.test(value))throw apiError(400,'INVALID_WORKSPACE','A valid workspaceId is required.');}
function validCursor(value){if(typeof value!=='string'||value.length>160)return null;const split=value.lastIndexOf('|');if(split<1)return null;const timestamp=value.slice(0,split),id=value.slice(split+1);if(!Number.isFinite(Date.parse(timestamp))||!UUID.test(id))return null;return{timestamp,id};}
function dateFilter(value,name){if(value===undefined)return null;if(typeof value!=='string'||!value.trim()||!Number.isFinite(Date.parse(value)))throw apiError(400,'INVALID_DATE_FILTER',name+' must be a valid ISO date.');return new Date(value).toISOString();}

export function createUsageEventsRouter({production=false,databaseContext={withWorkspaceTransaction}}){
  const router=Router();
  const authenticate=createAuthMiddleware({production,databaseContext});
  router.get('/',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth)return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
    const limitRaw=req.query.limit===undefined?50:Number(req.query.limit);
    if(!Number.isInteger(limitRaw)||limitRaw<1||limitRaw>100)throw apiError(400,'INVALID_LIMIT','Limit must be an integer between 1 and 100.');
    const runId=req.query.runId;
    if(runId!==undefined&&!UUID.test(runId))throw apiError(400,'INVALID_RUN','Run ID is invalid.');
    const from=dateFilter(req.query.from,'from');
    const to=dateFilter(req.query.to,'to');
    if(from&&to&&Date.parse(from)>=Date.parse(to))throw apiError(400,'INVALID_DATE_RANGE','from must be earlier than to.');
    const cursor=req.query.before===undefined?null:validCursor(req.query.before);
    if(req.query.before!==undefined&&!cursor)throw apiError(400,'INVALID_CURSOR','The usage-event cursor is invalid.');
    const result=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const summary=await db.query(
        `SELECT COUNT(*)::int AS total_events,
          COUNT(*) FILTER (WHERE usage_status='reported')::int AS reported_events,
          COUNT(*) FILTER (WHERE usage_status='partial')::int AS partial_events,
          COUNT(*) FILTER (WHERE usage_status='missing')::int AS missing_events,
          COUNT(*) FILTER (WHERE outcome='unknown')::int AS unresolved_events,
          COUNT(*) FILTER (WHERE pricing_status='priced')::int AS priced_events,
          COUNT(*) FILTER (WHERE pricing_status IS DISTINCT FROM 'priced')::int AS unpriced_events,
          SUM(estimated_cost) FILTER (WHERE pricing_status='priced') AS known_estimated_cost_usd
         FROM provider_usage_events
         WHERE workspace_id=$1 AND ($2::uuid IS NULL OR run_id=$2)
           AND ($3::timestamptz IS NULL OR started_at >= $3)
           AND ($4::timestamptz IS NULL OR started_at < $4)`,
        [workspaceId,runId||null,from,to]
      );
      const runSummaries=await db.query(
        `SELECT run_id,COUNT(*)::int AS provider_calls,
          COUNT(DISTINCT task_id)::int AS provider_task_count,
          COUNT(*) FILTER (WHERE usage_status='reported')::int AS reported_events,
          COUNT(*) FILTER (WHERE usage_status='partial')::int AS partial_events,
          COUNT(*) FILTER (WHERE usage_status='missing')::int AS missing_events,
          COUNT(*) FILTER (WHERE outcome='unknown')::int AS unresolved_events,
          SUM(input_tokens) AS input_tokens,SUM(output_tokens) AS output_tokens,
          SUM(cached_input_tokens) AS cached_input_tokens,
          MAX(started_at) AS last_activity,
          ARRAY_AGG(DISTINCT provider||'/'||model_id ORDER BY provider||'/'||model_id) AS model_routes
         FROM provider_usage_events
         WHERE workspace_id=$1 AND ($2::uuid IS NULL OR run_id=$2)
           AND ($3::timestamptz IS NULL OR started_at >= $3)
           AND ($4::timestamptz IS NULL OR started_at < $4)
         GROUP BY run_id ORDER BY MAX(started_at) DESC LIMIT 20`,
        [workspaceId,runId||null,from,to]
      );
      const events=await db.query(
        `SELECT id,run_id,task_id,attempt_number,route_index,provider_connection_id,
          provider,model_id,outcome,usage_status,input_tokens,output_tokens,
          pricing_status,pricing_currency,estimated_cost,pricing_rate_id,priced_at,
          cached_input_tokens,cache_creation_input_tokens,reasoning_output_tokens,
          provider_total_tokens,http_status,latency_ms,error_code,started_at,
          response_received_at,completed_at
         FROM provider_usage_events
         WHERE workspace_id=$1 AND ($2::uuid IS NULL OR run_id=$2)
           AND ($3::timestamptz IS NULL OR started_at >= $3)
           AND ($4::timestamptz IS NULL OR started_at < $4)
           AND ($5::timestamptz IS NULL OR (started_at,id)<($5::timestamptz,$6::uuid))
         ORDER BY started_at DESC,id DESC LIMIT $7`,
        [workspaceId,runId||null,from,to,cursor?.timestamp||null,cursor?.id||null,limitRaw+1]
      );
      return{summary:summary.rows[0],runSummaries:runSummaries.rows,events:events.rows};
    });
    const hasMore=result.events.length>limitRaw;
    const rows=result.events.slice(0,limitRaw);
    const last=rows.at(-1);
    const nextCursor=hasMore&&last?last.started_at.toISOString()+'|'+last.id:null;
    res.setHeader('Cache-Control','no-store');
    return res.json({
      summary:{
        totalEvents:result.summary.total_events,
        reportedEvents:result.summary.reported_events,
        partialEvents:result.summary.partial_events,
        missingEvents:result.summary.missing_events,
        unresolvedEvents:result.summary.unresolved_events,
        pricedEvents:result.summary.priced_events,
        unpricedEvents:result.summary.unpriced_events,
        knownEstimatedCostUsd:result.summary.known_estimated_cost_usd==null?null:Number(result.summary.known_estimated_cost_usd),
        pricingCurrency:'USD'
      },
      runSummaries:result.runSummaries.map(row=>({
        runId:row.run_id,providerCalls:row.provider_calls,providerTaskCount:row.provider_task_count,
        reportedEvents:row.reported_events,partialEvents:row.partial_events,
        missingEvents:row.missing_events,unresolvedEvents:row.unresolved_events,
        inputTokens:row.input_tokens===null?null:Number(row.input_tokens),
        outputTokens:row.output_tokens===null?null:Number(row.output_tokens),
        cachedInputTokens:row.cached_input_tokens===null?null:Number(row.cached_input_tokens),
        lastActivity:row.last_activity,modelRoutes:row.model_routes||[]
      })),
      events:rows.map(row=>({
        id:row.id,runId:row.run_id,taskId:row.task_id,attemptNumber:row.attempt_number,
        routeIndex:row.route_index,providerConnectionId:row.provider_connection_id,
        provider:row.provider,modelId:row.model_id,outcome:row.outcome,usageStatus:row.usage_status,
        pricingStatus:row.pricing_status,pricingCurrency:row.pricing_currency,
        estimatedCost:row.estimated_cost==null?null:Number(row.estimated_cost),pricingRateId:row.pricing_rate_id,pricedAt:row.priced_at,
        inputTokens:row.input_tokens===null?null:Number(row.input_tokens),
        outputTokens:row.output_tokens===null?null:Number(row.output_tokens),
        cachedInputTokens:row.cached_input_tokens===null?null:Number(row.cached_input_tokens),
        cacheCreationInputTokens:row.cache_creation_input_tokens===null?null:Number(row.cache_creation_input_tokens),
        reasoningOutputTokens:row.reasoning_output_tokens===null?null:Number(row.reasoning_output_tokens),
        providerTotalTokens:row.provider_total_tokens===null?null:Number(row.provider_total_tokens),
        httpStatus:row.http_status,latencyMs:row.latency_ms,errorCode:row.error_code,
        startedAt:row.started_at,responseReceivedAt:row.response_received_at,completedAt:row.completed_at
      })),
      filters:{from,to},
      page:{limit:limitRaw,hasMore,nextCursor}
    });
  }));
  return router;
}
