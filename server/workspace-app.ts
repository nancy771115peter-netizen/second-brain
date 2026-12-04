import express from 'express';
import path from 'node:path';
import { z, ZodError } from 'zod';
import { createReadStream } from 'node:fs';
import { DomainError } from './domain.js';
import { WorkspaceStore } from './workspace-store.js';
import { safeFileId, storeStream } from './stream-files.js';
import type { DocumentWrite } from './document-store.js';
import {PackagesV2} from './packages-v2.js';
import {randomUUID} from 'node:crypto';
import {rm,mkdir} from 'node:fs/promises';
export function createWorkspaceApp(store:WorkspaceStore) {
 const app=express();app.disable('x-powered-by');
 const packages=new PackagesV2(store),jobs=new Map<string,{status:string;bytes:number;phase?:string;done?:number;total?:number;error?:string;archive?:string;directory?:string;controller:AbortController}>();
 app.use((req,res,next)=>{res.setHeader('X-Content-Type-Options','nosniff');const host=req.headers.host??'';if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host))return res.status(403).json({error:'服务仅面向本机。'});if(req.headers.origin&&req.headers.origin!==`http://${host}`)return res.status(403).json({error:'仅允许本机工作台请求。'});next();});
 app.use('/api/v2/commit',express.json({limit:'128mb'}));
 app.get('/api/info',(_req,res)=>res.json({appId:'course-second-brain',schemaVersion:2,directory:store.directory}));
 app.get('/api/v2/workspace',(_req,res)=>res.json(store.state()));
 app.get('/api/v2/diagnostics',(_req,res)=>res.json({documentReads:store.native.reads,memory:process.memoryUsage()}));
 app.get('/api/v2/document/:id',(req,res)=>{const d=store.doc(String(req.params.id));res.json(d?{...d,bytes:d.bytes.toString('base64')}:null);});
 app.post('/api/v2/commit',async(req,res)=>{
  if(req.body?.commands?.length>100||req.body?.documents?.length>20)throw new DomainError('单次提交数量超限。');
  const input=z.object({expectedRevision:z.number().int().nonnegative(),epoch:z.number().int().positive(),commands:z.array(z.object({kind:z.string()}).passthrough()).max(100),documents:z.array(z.object({id:z.string(),kind:z.enum(['knowledge','board','course-note']),ownerId:z.string(),generation:z.number().int().positive(),expectedRevision:z.number().int().nonnegative(),bytes:z.string().max(20_000_000)})).max(20).default([])}).parse(req.body);
  const documents:DocumentWrite[]=input.documents.map(d=>({...d,bytes:Buffer.from(d.bytes,'base64')}));res.json(await store.commit({...input,documents}));
 });
 app.get('/api/v2/search',(req,res)=>res.json(store.search(String(req.query.q??'').slice(0,200),req.query.courseId?String(req.query.courseId):undefined,Math.max(0,Number(req.query.offset)||0))));
 app.post('/api/v2/analysis',express.json(),async(req,res)=>{const input=z.object({courseId:z.string(),nodeIds:z.array(z.string()).min(1).max(100)}).parse(req.body);res.json(await store.analysis(input.courseId,input.nodeIds));});
 app.put('/api/blobs/:id',async(req,res)=>{const id=safeFileId(String(req.params.id));const controller=new AbortController();req.on('aborted',()=>controller.abort());const result=await storeStream(path.join(store.directory,'assets'),id,req,{signal:controller.signal});store.native.db.prepare('INSERT OR IGNORE INTO blob_catalog VALUES (?,?,?)').run(id,result.hash,result.size);res.json(result);});
 app.get('/api/blobs/:id',(req,res)=>res.type('application/octet-stream').sendFile(path.join(store.directory,'assets',safeFileId(String(req.params.id)))));
 app.get('/api/blobs',(_req,res)=>res.json((store.native.db.prepare('SELECT id FROM blob_catalog').all() as {id:string}[]).map(x=>x.id)));
 app.post('/api/v2/export',express.json(),(req,res)=>{
  const kind=z.enum(['full','course','git']).parse(req.body.kind),id=randomUUID(),job={status:'running',bytes:0,controller:new AbortController()} as {status:string;bytes:number;phase?:string;done?:number;total?:number;error?:string;archive?:string;directory?:string;controller:AbortController};jobs.set(id,job);
  void packages.export(kind,req.body.courseId,{signal:job.controller.signal,progress:bytes=>{job.bytes=bytes;},phase:(phase,done,total)=>Object.assign(job,{phase,done,total})}).then(result=>{Object.assign(job,result,{status:'complete'});}).catch(e=>{job.status=job.controller.signal.aborted?'cancelled':'failed';job.error=job.controller.signal.aborted?'已取消导出。':e.message;});res.status(202).json({id});
 });
 app.get('/api/v2/exports',(_req,res)=>res.json([...jobs].map(([id,j])=>({id,status:j.status,bytes:j.bytes,phase:j.phase,done:j.done,total:j.total,error:j.error})).reverse().slice(0,10)));
 app.get('/api/v2/export/:id',(req,res)=>{const j=jobs.get(String(req.params.id));if(!j)throw new DomainError('导出任务不存在。');res.json({status:j.status,bytes:j.bytes,phase:j.phase,done:j.done,total:j.total,error:j.error});});
 app.delete('/api/v2/export/:id',async(req,res)=>{const j=jobs.get(String(req.params.id));j?.controller.abort();if(j?.status==='complete'&&j.directory)await rm(j.directory,{recursive:true,force:true});res.json({cancelled:true});});
 app.get('/api/v2/export/:id/download',(req,res)=>{const j=jobs.get(String(req.params.id));if(!j?.archive||j.status!=='complete')throw new DomainError('导出尚未完成。');res.download(j.archive,path.basename(j.archive));});
 app.post('/api/v2/import',async(req,res)=>{const directory=path.join(store.directory,'history','uploads');await mkdir(directory,{recursive:true});const id=randomUUID(),file=path.join(directory,id),controller=new AbortController();res.on('close',()=>{if(!res.writableEnded)controller.abort();});try{await storeStream(directory,id,req,{limit:128*1024**3,signal:controller.signal});const preview=await packages.preview(file,{signal:controller.signal});res.json(preview);}finally{await rm(file,{force:true});}});
 app.post('/api/v2/import/:id/apply',express.json({limit:'4mb'}),async(req,res)=>{const input=z.object({hash:z.string(),revision:z.number().int(),choices:z.record(z.enum(['local','incoming']))}).parse(req.body);res.json(await packages.apply(String(req.params.id),input));});
 app.post('/api/v2/import/:id/fill-attachments',express.json(),async(req,res)=>{const input=z.object({hash:z.string(),revision:z.number().int()}).parse(req.body);res.json(await packages.fillAttachments(String(req.params.id),input));});
 app.delete('/api/v2/import/:id',async(req,res)=>{await packages.cancel(String(req.params.id));res.json({cancelled:true});});
 return app;
}
export function workspaceError(err:any,_req:express.Request,res:express.Response,_next:express.NextFunction){res.status(err.status??(err instanceof ZodError?400:500)).json({code:err.code,error:err instanceof ZodError?`数据格式有误：${err.issues.map(i=>i.message).join('；')}`:err instanceof DomainError?err.message:'保存或读取失败，请检查数据目录和服务状态。'});}
