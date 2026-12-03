import express from 'express';
import { z, ZodError } from 'zod';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DomainError } from './domain.js';
import { ProjectStore } from './storage.js';
export function createApp(store:ProjectStore){
  const app=express();app.disable('x-powered-by');
  app.use((req,res,next)=>{res.setHeader('X-Content-Type-Options','nosniff');const host=req.headers.host??'';if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host))return res.status(403).json({error:'服务仅面向本机。'});const origin=req.headers.origin;if(origin&&origin!==`http://${host}`&&origin!==`https://${host}`)return res.status(403).json({error:'仅允许本机工作台发起请求。'});next();});
  app.use('/api/mutate',express.json({limit:'40mb'}));
  app.get('/api/project',async(_req,res)=>res.json(await store.read()));
  app.get('/api/info',(_req,res)=>res.json({appId:'course-second-brain',directory:store.directory}));
  app.post('/api/mutate',async(req,res)=>{if(Array.isArray(req.body?.actions)&&req.body.actions.length>100)throw new DomainError('单次操作不能超过 100 条。');const input=z.object({expectedRevision:z.number().int(),actions:z.array(z.object({kind:z.string()}).passthrough()).max(100),docs:z.record(z.string()).optional()}).parse(req.body);res.json(await store.mutate(input));});
  app.get('/api/blobs',async(_req,res)=>res.json(await store.blobIds()));
  app.put('/api/blobs/:id',express.raw({type:()=>true,limit:'25mb'}),async(req,res)=>{res.json(await store.putBlob(String(req.params.id),req.body));});
  app.get('/api/blobs/:id',async(req,res)=>{res.type('application/octet-stream').send(await store.getBlob(String(req.params.id)));});
  app.get('/api/backup',async(_req,res)=>{res.setHeader('Content-Disposition',`attachment; filename="second-brain-${new Date().toISOString().slice(0,10)}.zip"`);res.type('application/zip').send(Buffer.from(await store.backup()));});
  app.post('/api/restore',express.raw({type:()=>true,limit:'100mb'}),async(req,res)=>res.json(await store.restore(req.body,Number(req.headers['x-project-revision']))));
  app.use((err:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{res.status(err.status??(err instanceof ZodError?400:500)).json({code:err.code,error:err instanceof ZodError?`数据格式有误：${err.issues.map(i=>i.message).join('；')}`:err instanceof DomainError?err.message:err.code==='ENOENT'?'文件不存在。':'保存或读取失败，请检查数据目录和服务状态。'});});
  return app;
}
