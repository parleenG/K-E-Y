import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { createAuthMiddleware } from './auth.js';
import { withUserTransaction, withWorkspaceTransaction } from '../db/pool.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_HTML_BYTES=650*1024;
const MAX_FILES=100;
const MAX_FILE_BYTES=256*1024;
const MAX_TOTAL_FILE_BYTES=700*1024;

function asyncRoute(fn) { return (req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next); }
function apiError(status,code,message) { const error=new Error(message);error.status=status;error.code=code;return error; }
function validateWorkspace(value) {
  if(typeof value!=='string'||!UUID.test(value)) throw apiError(400,'INVALID_WORKSPACE','A valid workspaceId is required.');
}
function checkOrigin(req,{production,webOrigin}) {
  const origin=req.get('origin');
  if((production&&!origin)||(origin&&origin!==webOrigin)) throw apiError(403,'ORIGIN_NOT_ALLOWED','Request origin is not allowed.');
}
function cleanText(value,max,label,{required=false}={}) {
  if(typeof value!=='string') throw apiError(400,'INVALID_'+label.toUpperCase(),label+' must be text.');
  const text=value.trim();
  if((required&&!text)||Buffer.byteLength(text,'utf8')>max) throw apiError(400,'INVALID_'+label.toUpperCase(),label+' is empty or too long.');
  return text;
}
function normalizeFiles(value) {
  if(value===undefined) return [];
  if(!Array.isArray(value)||value.length>MAX_FILES) throw apiError(400,'INVALID_SOURCE_FILES','Source files must be an array of at most 100 files.');
  let total=0;
  const seen=new Set();
  return value.map((file)=>{
    const path=typeof file?.path==='string'?file.path.trim():'';
    const content=typeof file?.content==='string'?file.content:null;
    const language=typeof file?.language==='string'?file.language.slice(0,40):'text';
    if(!path||path.length>240||path.startsWith('/')||/^[a-z]:/i.test(path)||path.includes('\\')||path.split('/').some((part)=>!part||part==='.'||part==='..')||content===null) {
      throw apiError(400,'INVALID_SOURCE_FILE','A source file has an invalid path or content.');
    }
    if(seen.has(path)) throw apiError(400,'DUPLICATE_SOURCE_FILE','Source file paths must be unique.');
    seen.add(path);
    const bytes=Buffer.byteLength(content,'utf8');
    if(bytes>MAX_FILE_BYTES) throw apiError(413,'SOURCE_FILE_TOO_LARGE','A source file exceeds the 256 KB limit.');
    total+=bytes;
    if(total>MAX_TOTAL_FILE_BYTES) throw apiError(413,'SOURCE_FILES_TOO_LARGE','Combined source files exceed the 700 KB limit.');
    return {path,content,language};
  });
}
function normalizeArtifact(body) {
  const htmlDoc=cleanText(body?.htmlDoc,MAX_HTML_BYTES,'htmlDoc',{required:true});
  const language=['html','react','multi-file'].includes(body?.language)?body.language:'html';
  const sourceFiles=normalizeFiles(body?.sourceFiles);
  const totalBytes=Buffer.byteLength(htmlDoc,'utf8')+sourceFiles.reduce((sum,file)=>sum+Buffer.byteLength(file.content,'utf8'),0);
  if(totalBytes>MAX_TOTAL_FILE_BYTES) throw apiError(413,'ARTIFACT_TOO_LARGE','The combined preview and source files exceed the 700 KB request limit.');
  return {htmlDoc,language,sourceFiles};
}
function publicBuild(row) {
  return {id:row.id,workspaceId:row.workspace_id,projectId:row.project_id,title:row.title,objective:row.objective,
    currentVersion:row.current_version,status:row.status,createdAt:row.created_at,updatedAt:row.updated_at};
}
function sameSourceFiles(left,right) {
  if(!Array.isArray(left)||!Array.isArray(right)||left.length!==right.length) return false;
  return left.every((file,index)=>file?.path===right[index]?.path&&file?.content===right[index]?.content&&
    (file?.language||'text')===(right[index]?.language||'text'));
}
function publicVersion(row,sourceRunResult=row.source_run_result) {
  const verification=sourceRunResult&&typeof sourceRunResult==='object'?sourceRunResult:null;
  return {id:row.id,buildId:row.build_id,version:row.version,sourceRunId:row.source_run_id,
    sourceRunVerification:row.source_run_id?{
      verified:verification?.verified===true,
      verificationStatus:typeof verification?.verificationStatus==='string'?verification.verificationStatus:'not_available',
      semanticVerification:verification?.verification?.semanticVerification||null,
      verifiedAt:verification?.verification?.verifiedAt||null
    }:null,
    changeRequest:row.change_request,changeSummary:row.change_summary,language:row.language,
    htmlDoc:row.html_doc,sourceFiles:row.source_files||[],createdAt:row.created_at};
}

export function createBuildRouter({production=false,webOrigin='http://localhost:5173',
  databaseContext={withUserTransaction,withWorkspaceTransaction}}={}) {
  const router=Router();
  const authenticate=createAuthMiddleware({production,databaseContext});

  router.get('/',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
    const rows=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const result=await db.query(
        'SELECT id,workspace_id,project_id,title,objective,current_version,status,created_at,updated_at FROM build_artifacts WHERE workspace_id=$1 AND status=$2 ORDER BY updated_at DESC LIMIT 100',
        [workspaceId,'active']
      );
      return result.rows;
    });
    res.setHeader('Cache-Control','no-store');
    return res.json({builds:rows.map(publicBuild)});
  }));

  router.post('/',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req,{production,webOrigin});
    const {workspaceId,projectId=null,sourceRunId=null}=req.body||{};
    validateWorkspace(workspaceId);
    if(projectId!==null&&!UUID.test(projectId)) throw apiError(400,'INVALID_PROJECT','Project ID is invalid.');
    if(sourceRunId!==null&&!UUID.test(sourceRunId)) throw apiError(400,'INVALID_RUN_ID','Source run ID is invalid.');
    const clientBuildId=req.body?.clientBuildId??null;
    if(clientBuildId!==null&&(typeof clientBuildId!=='string'||!UUID.test(clientBuildId))) throw apiError(400,'INVALID_CLIENT_BUILD_ID','Client build ID is invalid.');
    const title=cleanText(req.body?.title,160,'title',{required:true});
    const objective=cleanText(req.body?.objective||'',10000,'objective');
    const artifact=normalizeArtifact(req.body);
    let sourceRunResult=null;
    const result=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      if(projectId) {
        const project=await db.query('SELECT id FROM projects WHERE workspace_id=$1 AND id=$2',[workspaceId,projectId]);
        if(!project.rowCount) throw apiError(404,'PROJECT_NOT_FOUND','Project not found in this workspace.');
      }
      if(sourceRunId) {
        const run=await db.query("SELECT id,result,project_id FROM runs WHERE workspace_id=$1 AND id=$2 AND status='completed'",[workspaceId,sourceRunId]);
        if(!run.rowCount) throw apiError(409,'SOURCE_RUN_NOT_COMPLETED','A build can only be published from a completed run in this workspace.');
        if(run.rows[0].project_id!==projectId) throw apiError(409,'SOURCE_RUN_PROJECT_MISMATCH','The source run must belong to the same project as this build.');
        sourceRunResult=run.rows[0].result;
      }
      const id=clientBuildId||randomUUID();
      const inserted=await db.query(
        'INSERT INTO build_artifacts (id,workspace_id,project_id,created_by,title,objective,current_version) VALUES ($1,$2,$3,$4,$5,$6,1) ON CONFLICT (id) DO NOTHING RETURNING id,workspace_id,project_id,title,objective,current_version,status,created_at,updated_at',
        [id,workspaceId,projectId,req.auth.userId,title,objective]
      );
      if(!inserted.rowCount) {
        const existing=await db.query(
          'SELECT id,workspace_id,project_id,created_by,title,objective,current_version,status,created_at,updated_at FROM build_artifacts WHERE id=$1 FOR UPDATE',
          [id]
        );
        const existingBuild=existing.rows[0];
        if(!existingBuild||existingBuild.workspace_id!==workspaceId||existingBuild.created_by!==req.auth.userId||existingBuild.status!=='active') {
          throw apiError(409,'BUILD_IDEMPOTENCY_CONFLICT','This client build ID is already associated with another build.');
        }
        const existingVersion=await db.query(
          'SELECT v.*,r.result AS source_run_result FROM build_artifact_versions v LEFT JOIN runs r ON r.workspace_id=v.workspace_id AND r.id=v.source_run_id WHERE v.workspace_id=$1 AND v.build_id=$2 AND v.version=1',
          [workspaceId,id]
        );
        const savedVersion=existingVersion.rows[0];
        const sameArtifact=existingBuild.project_id===projectId&&existingBuild.title===title&&existingBuild.objective===objective&&
          savedVersion&&savedVersion.source_run_id===sourceRunId&&savedVersion.language===artifact.language&&
          savedVersion.html_doc===artifact.htmlDoc&&sameSourceFiles(savedVersion.source_files||[],artifact.sourceFiles);
        if(!sameArtifact) throw apiError(409,'BUILD_IDEMPOTENCY_CONFLICT','This client build ID was already used for different build content.');
        const latestVersion=existingBuild.current_version===1?savedVersion:(await db.query(
          'SELECT v.*,r.result AS source_run_result FROM build_artifact_versions v LEFT JOIN runs r ON r.workspace_id=v.workspace_id AND r.id=v.source_run_id WHERE v.workspace_id=$1 AND v.build_id=$2 AND v.version=$3',
          [workspaceId,id,existingBuild.current_version]
        )).rows[0];
        return {build:existingBuild,version:latestVersion,sourceRunResult:latestVersion?.source_run_result,reused:true};
      }
      const version=await db.query(
        'INSERT INTO build_artifact_versions (id,workspace_id,build_id,version,source_run_id,created_by,change_request,change_summary,language,html_doc,source_files) VALUES ($1,$2,$3,1,$4,$5,$6,$7,$8,$9,$10::jsonb) RETURNING *',
        [randomUUID(),workspaceId,id,sourceRunId,req.auth.userId,objective,'Initial version',artifact.language,artifact.htmlDoc,JSON.stringify(artifact.sourceFiles)]
      );
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId,req.auth.userId,'build.created','build',id,{version:1,sourceRunId}]);
      return {build:inserted.rows[0],version:version.rows[0],sourceRunResult,reused:false};
    });
    res.setHeader('Cache-Control','no-store');
    return res.status(201).json({build:publicBuild(result.build),version:publicVersion(result.version,result.sourceRunResult)});
  }));

  router.get('/:id',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    const workspaceId=req.query.workspaceId;validateWorkspace(workspaceId);
    if(!UUID.test(req.params.id)) throw apiError(400,'INVALID_BUILD_ID','Build ID is invalid.');
    const result=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db)=>{
      const build=await db.query('SELECT id,workspace_id,project_id,title,objective,current_version,status,created_at,updated_at FROM build_artifacts WHERE workspace_id=$1 AND id=$2 AND status=$3',[workspaceId,req.params.id,'active']);
      if(!build.rowCount) return null;
      const versions=await db.query(
        'SELECT v.id,v.build_id,v.version,v.source_run_id,v.change_request,v.change_summary,v.language,v.created_at,r.result AS source_run_result FROM build_artifact_versions v LEFT JOIN runs r ON r.workspace_id=v.workspace_id AND r.id=v.source_run_id WHERE v.workspace_id=$1 AND v.build_id=$2 ORDER BY v.version DESC LIMIT 50',
        [workspaceId,req.params.id]
      );
      const current=await db.query(
        'SELECT v.*,r.result AS source_run_result FROM build_artifact_versions v LEFT JOIN runs r ON r.workspace_id=v.workspace_id AND r.id=v.source_run_id WHERE v.workspace_id=$1 AND v.build_id=$2 AND v.version=$3',
        [workspaceId,req.params.id,build.rows[0].current_version]
      );
      return {build:build.rows[0],versions:versions.rows,currentVersion:current.rows[0]||null};
    });
    if(!result) return res.status(404).json({error:{code:'BUILD_NOT_FOUND',message:'Build not found.'}});
    res.setHeader('Cache-Control','no-store');
    return res.json({build:publicBuild(result.build),versions:result.versions.map(row=>publicVersion(row)),currentVersion:result.currentVersion?publicVersion(result.currentVersion):null});
  }));

  router.post('/:id/versions',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req,{production,webOrigin});
    const {workspaceId,sourceRunId=null,baseVersion}=req.body||{};
    validateWorkspace(workspaceId);
    if(!UUID.test(req.params.id)) throw apiError(400,'INVALID_BUILD_ID','Build ID is invalid.');
    if(sourceRunId!==null&&!UUID.test(sourceRunId)) throw apiError(400,'INVALID_RUN_ID','Source run ID is invalid.');
    if(!Number.isSafeInteger(baseVersion)||baseVersion<1) throw apiError(400,'INVALID_BASE_VERSION','The current build version is required.');
    const changeRequest=cleanText(req.body?.changeRequest,10000,'changeRequest',{required:true});
    const changeSummary=cleanText(req.body?.changeSummary||'Update applied',10000,'changeSummary');
    const artifact=normalizeArtifact(req.body);
    let sourceRunResult=null;
    const result=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db,membership)=>{
      const build=await db.query('SELECT id,workspace_id,project_id,title,objective,created_by,current_version,status,created_at,updated_at FROM build_artifacts WHERE workspace_id=$1 AND id=$2 AND status=$3 FOR UPDATE',[workspaceId,req.params.id,'active']);
      if(!build.rowCount) return null;
      const current=build.rows[0];
      if(current.created_by!==req.auth.userId&&membership.role!=='owner'&&membership.role!=='admin') throw apiError(403,'FORBIDDEN','Only the build creator or a workspace administrator can update this build.');
      if(sourceRunId) {
        const run=await db.query("SELECT id,result,project_id FROM runs WHERE workspace_id=$1 AND id=$2 AND status='completed'",[workspaceId,sourceRunId]);
        if(!run.rowCount) throw apiError(409,'SOURCE_RUN_NOT_COMPLETED','An update can only be published from a completed run in this workspace.');
        if(run.rows[0].project_id!==current.project_id) throw apiError(409,'SOURCE_RUN_PROJECT_MISMATCH','The source run must belong to the same project as this build.');
        sourceRunResult=run.rows[0].result;
        const prior=await db.query(
          'SELECT v.*,r.result AS source_run_result FROM build_artifact_versions v LEFT JOIN runs r ON r.workspace_id=v.workspace_id AND r.id=v.source_run_id WHERE v.workspace_id=$1 AND v.build_id=$2 AND v.source_run_id=$3 ORDER BY v.version DESC LIMIT 1',
          [workspaceId,req.params.id,sourceRunId]
        );
        if(prior.rowCount) {
          const saved=prior.rows[0];
          const sameMutation=saved.change_request===changeRequest&&saved.change_summary===changeSummary&&
            saved.language===artifact.language&&saved.html_doc===artifact.htmlDoc&&
            sameSourceFiles(saved.source_files||[],artifact.sourceFiles);
          if(!sameMutation) throw apiError(409,'BUILD_VERSION_IDEMPOTENCY_CONFLICT','This run was already used to publish different build content.');
          const latestVersion=current.current_version===saved.version?saved:(await db.query(
            'SELECT v.*,r.result AS source_run_result FROM build_artifact_versions v LEFT JOIN runs r ON r.workspace_id=v.workspace_id AND r.id=v.source_run_id WHERE v.workspace_id=$1 AND v.build_id=$2 AND v.version=$3',
            [workspaceId,req.params.id,current.current_version]
          )).rows[0];
          return {build:current,version:latestVersion,sourceRunResult:latestVersion?.source_run_result,replayed:true};
        }
      }
      if(current.current_version!==baseVersion) throw apiError(409,'BUILD_VERSION_CONFLICT','This build changed while the update was running. Reload the latest version and retry.');
      const nextVersion=current.current_version+1;
      const version=await db.query(
        'INSERT INTO build_artifact_versions (id,workspace_id,build_id,version,source_run_id,created_by,change_request,change_summary,language,html_doc,source_files) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb) RETURNING *',
        [randomUUID(),workspaceId,req.params.id,nextVersion,sourceRunId,req.auth.userId,changeRequest,changeSummary,artifact.language,artifact.htmlDoc,JSON.stringify(artifact.sourceFiles)]
      );
      const updated=await db.query('UPDATE build_artifacts SET current_version=$3,updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING id,workspace_id,project_id,title,objective,current_version,status,created_at,updated_at',
        [workspaceId,req.params.id,nextVersion]);
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId,req.auth.userId,'build.version_created','build',req.params.id,{version:nextVersion,sourceRunId}]);
      return {build:updated.rows[0],version:version.rows[0],sourceRunResult};
    });
    if(!result) return res.status(404).json({error:{code:'BUILD_NOT_FOUND',message:'Build not found.'}});
    res.setHeader('Cache-Control','no-store');
    return res.status(result.replayed?200:201).json({build:publicBuild(result.build),version:publicVersion(result.version,result.sourceRunResult)});
  }));

  router.post('/:id/restore',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req,{production,webOrigin});
    const {workspaceId,version,baseVersion}=req.body||{};validateWorkspace(workspaceId);
    if(!UUID.test(req.params.id)) throw apiError(400,'INVALID_BUILD_ID','Build ID is invalid.');
    if(!Number.isSafeInteger(version)||version<1||!Number.isSafeInteger(baseVersion)||baseVersion<1) {
      throw apiError(400,'INVALID_VERSION','A source version and current base version are required.');
    }
    const result=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db,membership)=>{
      const build=await db.query('SELECT id,created_by,current_version FROM build_artifacts WHERE workspace_id=$1 AND id=$2 AND status=$3 FOR UPDATE',[workspaceId,req.params.id,'active']);
      if(!build.rowCount) return null;
      const current=build.rows[0];
      if(current.created_by!==req.auth.userId&&membership.role!=='owner'&&membership.role!=='admin') throw apiError(403,'FORBIDDEN','Only the build creator or a workspace administrator can restore this build.');
      if(current.current_version!==baseVersion) throw apiError(409,'BUILD_VERSION_CONFLICT','This build changed. Reload before restoring a version.');
      const prior=await db.query(
        'SELECT v.*,r.result AS source_run_result FROM build_artifact_versions v LEFT JOIN runs r ON r.workspace_id=v.workspace_id AND r.id=v.source_run_id WHERE v.workspace_id=$1 AND v.build_id=$2 AND v.version=$3',
        [workspaceId,req.params.id,version]
      );
      if(!prior.rowCount) throw apiError(404,'BUILD_VERSION_NOT_FOUND','The requested version was not found.');
      const nextVersion=current.current_version+1,source=prior.rows[0];
      const restored=await db.query(
        'INSERT INTO build_artifact_versions (id,workspace_id,build_id,version,source_run_id,created_by,change_request,change_summary,language,html_doc,source_files) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb) RETURNING *',
        [randomUUID(),workspaceId,req.params.id,nextVersion,source.source_run_id,req.auth.userId,'Restore version '+version,'Restored from version '+version,source.language,source.html_doc,JSON.stringify(source.source_files||[])]
      );
      const updated=await db.query('UPDATE build_artifacts SET current_version=$3,updated_at=now() WHERE workspace_id=$1 AND id=$2 RETURNING id,workspace_id,project_id,title,objective,current_version,status,created_at,updated_at',
        [workspaceId,req.params.id,nextVersion]);
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId,req.auth.userId,'build.version_restored','build',req.params.id,{restoredVersion:version,newVersion:nextVersion}]);
      return {build:updated.rows[0],version:restored.rows[0],sourceRunResult:source.source_run_result};
    });
    if(!result) return res.status(404).json({error:{code:'BUILD_NOT_FOUND',message:'Build not found.'}});
    res.setHeader('Cache-Control','no-store');
    return res.status(201).json({build:publicBuild(result.build),version:publicVersion(result.version,result.sourceRunResult)});
  }));

  router.delete('/:id',authenticate,asyncRoute(async(req,res)=>{
    if(!req.auth) return res.status(401).json({error:{code:'UNAUTHENTICATED',message:'Sign in to continue.'}});
    checkOrigin(req,{production,webOrigin});
    const {workspaceId}=req.body||{};validateWorkspace(workspaceId);
    if(!UUID.test(req.params.id)) throw apiError(400,'INVALID_BUILD_ID','Build ID is invalid.');
    const deleted=await databaseContext.withWorkspaceTransaction(req.auth.userId,workspaceId,async(db,membership)=>{
      const build=await db.query('SELECT id,created_by FROM build_artifacts WHERE workspace_id=$1 AND id=$2 AND status=$3 FOR UPDATE',[workspaceId,req.params.id,'active']);
      if(!build.rowCount) return false;
      if(build.rows[0].created_by!==req.auth.userId&&membership.role!=='owner'&&membership.role!=='admin') throw apiError(403,'FORBIDDEN','Only the build creator or a workspace administrator can delete this build.');
      await db.query("UPDATE build_artifacts SET status='archived',updated_at=now() WHERE workspace_id=$1 AND id=$2",[workspaceId,req.params.id]);
      await db.query('INSERT INTO audit_logs (workspace_id,actor_user_id,action,resource_type,resource_id,metadata) VALUES ($1,$2,$3,$4,$5,$6)',
        [workspaceId,req.auth.userId,'build.archived','build',req.params.id,{}]);
      return true;
    });
    if(!deleted) return res.status(404).json({error:{code:'BUILD_NOT_FOUND',message:'Build not found.'}});
    return res.status(204).end();
  }));

  return router;
}
