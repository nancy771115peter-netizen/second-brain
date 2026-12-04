import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import * as Y from 'yjs';
import { DocumentStore, type DocumentWrite } from '../server/document-store.js';
import { storeStream, safeFileId } from '../server/stream-files.js';
import { createServer } from 'vite';

const directory=path.resolve('test-results/stage0-native');await mkdir(directory,{recursive:true});
const store=await DocumentStore.open(directory);
if(store.state().revision===0) {
  const fixture=JSON.parse(await readFile('tests/fixtures/native-project.json','utf8'));
  const documents:DocumentWrite[]=[];
  for(let i=0;i<12000;i++)for(const kind of ['knowledge','course-note'] as const)documents.push({id:`${kind}-${i}`,kind,ownerId:`owner-${i}`,generation:1,expectedRevision:0,bytes:Buffer.from(fixture.docs['knowledge-kernel'],'base64')});
  for(let i=0;i<180;i++)documents.push({id:`board-${i}`,kind:'board',ownerId:`map-${i}`,generation:1,expectedRevision:0,bytes:Buffer.from(fixture.docs['board-chapter'],'base64')});
  store.commit({expectedRevision:0,epoch:1,documents});
  console.log(`Seeded ${documents.length} documents in isolated SQLite.`);
}
const app=express();app.use(express.json({limit:'20mb'}));
app.get('/lab/info',(_req,res)=>res.json({state:store.state(),reads:store.reads,count:store.db.prepare('SELECT count(*) AS n FROM documents').get(),memory:process.memoryUsage()}));
app.get('/lab/catalog',(_req,res)=>res.json(store.list()));
app.get('/lab/doc/:id',(req,res)=>{const d=store.read(String(req.params.id));if(!d)return res.sendStatus(404);res.json({...d,bytes:d.bytes.toString('base64')});});
app.put('/lab/doc/:id',(req,res)=>{const old=store.read(String(req.params.id))!;store.commit({...store.state(),expectedRevision:store.state().revision,documents:[{...old,generation:req.body.generation,expectedRevision:req.body.revision,bytes:Buffer.from(req.body.bytes,'base64')}]});res.json({revision:store.read(old.id)!.revision});});
app.put('/lab/blob/:id',async(req,res)=>res.json(await storeStream(path.join(directory,'assets'),safeFileId(String(req.params.id)),req)));
app.get('/lab/blob/:id',(req,res)=>res.sendFile(path.join(directory,'assets',safeFileId(String(req.params.id)))));
app.post('/lab/evidence',async(req,res)=>{await mkdir('docs/verification',{recursive:true});await writeFile('docs/verification/stage0-native.json',JSON.stringify({...req.body,serverReads:store.reads,serverMemory:process.memoryUsage()},null,2));res.json({saved:true});});
const vite=await createServer({server:{middlewareMode:true},appType:'mpa'});app.use(vite.middlewares);
app.use((e:any,_req:any,res:any,_next:any)=>res.status(e.status??500).json({error:e.message}));
const server=app.listen(4320,'127.0.0.1',()=>console.log('Native stage0 lab http://127.0.0.1:4320/native-lab.html'));
process.on('SIGINT',()=>server.close(()=>{store.close();process.exit(0);}));
