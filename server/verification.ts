import type express from 'express';
import {appendFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import {z} from 'zod';
import type {WorkspaceStore} from './workspace-store.js';

/** Explicit local acceptance mode; never enabled by a normal production launch. */
export function installVerification(app:express.Express,store:WorkspaceStore,json:typeof express.json){
 const filename=path.join(store.directory,'verification.jsonl');
 const row=z.object({runId:z.string().regex(/^[\w-]{1,100}$/),name:z.string().max(100),context:z.string().max(200).optional(),ms:z.number().finite().nonnegative().optional(),bytes:z.number().finite().nonnegative().optional(),heapBytes:z.number().finite().nonnegative().optional(),method:z.string().max(100).optional(),error:z.string().max(300).optional(),at:z.string().max(50)});
 app.post('/api/v2/verification',json({limit:'32kb'}),async(req,res)=>{const record=row.parse(req.body);await appendFile(filename,JSON.stringify({...record,server:process.memoryUsage(),documentReads:store.native.reads})+'\n');res.json({recorded:true});});
 app.get('/api/v2/verification',async(req,res)=>{const runId=String(req.query.runId??'');let text='';try{text=await readFile(filename,'utf8');}catch(e:any){if(e.code!=='ENOENT')throw e;}res.json(text.split('\n').filter(Boolean).map(line=>JSON.parse(line)).filter(record=>!runId||record.runId===runId).slice(-5000));});
}
