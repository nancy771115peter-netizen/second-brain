import { mkdir, statfs, stat, writeFile } from 'node:fs/promises';
import { createWriteStream, createReadStream } from 'node:fs';
import { createCipheriv, createHash } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import os from 'node:os';
import express from 'express';
import { storeStream, hashFile, MAX_ATTACHMENT_BYTES } from '../server/stream-files.js';
import { writeArchive, readArchive } from '../server/stream-archive.js';

// Explicit opt-in: >4 GiB of actual different, difficult-to-compress bytes. Never targets data/.
if(!process.argv.includes('--large'))throw new Error('Use --large to run the isolated ZIP64 workload.');
const root=path.resolve('test-results',`scale-primitives-${Date.now()}`);
await mkdir(root,{recursive:true});const space=await statfs(root);
if(space.bavail*space.bsize<80*1024**3)throw new Error('Need 80 GiB free before the isolated workload.');
const seed='second-brain-stage0-2026-12-04',start=performance.now();
let peakRss=process.memoryUsage().rss;
const sample=setInterval(()=>{peakRss=Math.max(peakRss,process.memoryUsage().rss);},25);
const progress=(phase:string)=>console.log(`${phase}: ${Math.round((performance.now()-start)/1000)}s; RSS ${Math.round(process.memoryUsage().rss/1024**2)} MiB`);
const files:{name:string;filename:string}[]=[];
const source=path.join(root,'boundary-500MB.bin');
try {
  // AES-CTR gives a recorded deterministic high-entropy byte stream with distinct keys per file.
  for(let i=0;i<9;i++) {
    const filename=i===0?source:path.join(root,`asset-${i}.bin`);
    const key=createHash('sha256').update(`${seed}:${i}`).digest();
    async function* chunks(){for(let remaining=MAX_ATTACHMENT_BYTES;remaining>0;remaining-=1024**2)yield Buffer.alloc(Math.min(remaining,1024**2));}
    await pipeline(Readable.from(chunks()),createCipheriv('aes-256-ctr',key,Buffer.alloc(16)),createWriteStream(filename,{flags:'wx'}));
    files.push({name:`assets/file-${i}`,filename});progress(`generated ${i+1}/9`);
  }
  const app=express();const assets=path.join(root,'uploaded');let uploaded:any;
  app.put('/blob',async(req,res,next)=>{try{uploaded=await storeStream(assets,'boundary',req);res.json(uploaded);}catch(e){next(e);}});
  app.get('/blob',(_req,res)=>res.sendFile(path.join(assets,'boundary')));
  app.use((e:any,_req:any,res:any,_next:any)=>res.status(e.status??500).json({error:e.message}));
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
  const address=server.address() as import('node:net').AddressInfo;const url=`http://127.0.0.1:${address.port}/blob`;
  try {
    const response=await fetch(url,{method:'PUT',body:createReadStream(source),duplex:'half'} as unknown as RequestInit);
    if(!response.ok)throw new Error(await response.text());
    const result=await response.json();const expected=await hashFile(source);
    if(JSON.stringify(result)!==JSON.stringify(expected))throw new Error('500 MB upload hash differs.');
    const download=await fetch(url);if(!download.ok||!download.body)throw new Error('download failed');
    const hash=createHash('sha256');let size=0;for await(const chunk of download.body){size+=chunk.length;hash.update(chunk);}
    if(size!==expected.size||hash.digest('hex')!==expected.hash)throw new Error('500 MB download hash differs.');
    progress('500 MB HTTP round trip verified');
    const overflow=await fetch(url,{method:'PUT',body:Readable.from((async function*(){yield* createReadStream(source);yield Buffer.from([1]);})()),duplex:'half'} as unknown as RequestInit);
    if(overflow.status!==413)throw new Error('501st MB limit boundary not rejected.');
  } finally { await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve())); }
  const archive=path.join(root,'over-4GiB.zip');
  const exported=await writeArchive(archive,files,{seed,purpose:'isolated stage0 ZIP64'});progress('ZIP64 written');
  if(exported.bytes<=2**32)throw new Error('Archive did not cross 4 GiB.');
  const manifest=await readArchive(archive,path.join(root,'recovered'));progress('ZIP64 extracted and every hash verified');
  const report={at:new Date().toISOString(),root,seed,node:process.version,platform:process.platform,cpu:os.cpus()[0]?.model,totalMemory:os.totalmem(),freeBefore:space.bavail*space.bsize,
    files:Object.keys(manifest.files).length,attachmentBytes:9*MAX_ATTACHMENT_BYTES,boundaryBytes:MAX_ATTACHMENT_BYTES,archiveBytes:(await stat(archive)).size,
    peakServerRssBytes:peakRss,elapsedMs:performance.now()-start,hashes:manifest.files,httpRoundTrip:uploaded,overLimitRejected:true};
  await mkdir('docs/verification',{recursive:true});await writeFile('docs/verification/stage0-scale.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
} finally {clearInterval(sample);}
