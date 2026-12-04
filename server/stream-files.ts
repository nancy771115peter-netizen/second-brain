import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, unlink, link, stat } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DomainError } from './domain.js';

export const MAX_ATTACHMENT_BYTES=500_000_000;
export const safeFileId=(id:string)=>{if(!/^[a-zA-Z0-9_-]{1,200}$/.test(id))throw new DomainError('附件标识不合法。');return id;};
export async function hashFile(filename:string,signal?:AbortSignal) {
  const hash=createHash('sha256');let size=0;
  for await(const chunk of createReadStream(filename,{signal})) { size+=chunk.length;hash.update(chunk); }
  return {size,hash:hash.digest('hex')};
}
/** Immutable, bounded-memory upload. An interrupted stream never publishes its partial file. */
export async function storeStream(directory:string,id:string,source:Readable,options:{limit?:number;signal?:AbortSignal;progress?:(bytes:number)=>void}={}) {
  safeFileId(id);await mkdir(directory,{recursive:true});
  const temporary=path.join(directory,`.upload-${randomUUID()}`),target=path.join(directory,id);
  const hash=createHash('sha256');let size=0;
  const meter=new Transform({transform(chunk:Buffer,_encoding,callback) {
    size+=chunk.length;
    if(size>(options.limit??MAX_ATTACHMENT_BYTES))return callback(new DomainError('单个附件不能超过 500 MB。',413));
    hash.update(chunk);options.progress?.(size);callback(null,chunk);
  }});
  try {
    await pipeline(source,meter,createWriteStream(temporary,{flags:'wx'}),{signal:options.signal});
    const file=await open(temporary,'r+');try { await file.sync(); } finally { await file.close(); }
    const result={size,hash:hash.digest('hex')};
    options.signal?.throwIfAborted();
    try { await link(temporary,target); } catch(e:any) {
      if(e.code!=='EEXIST')throw e;
      const existing=await hashFile(target,options.signal);
      if(existing.size!==size||existing.hash!==result.hash)throw new DomainError('附件身份已存在且内容不同，未覆盖原附件。',409);
    }
    const published=await open(target,'r+');try{await published.sync();}finally{await published.close();}
    return result;
  } finally { await unlink(temporary).catch((e:any)=>{if(e.code!=='ENOENT')throw e;}); }
}
export async function fileSize(filename:string) { return (await stat(filename)).size; }
