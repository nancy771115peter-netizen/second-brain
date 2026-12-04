import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createHash } from 'node:crypto';
import yazl from 'yazl';
import yauzl from 'yauzl';
import { hashFile } from './stream-files.js';
import { DomainError } from './domain.js';

export type ArchiveEntry={name:string;filename:string};
type Manifest={format:'second-brain-stream';version:1;context:unknown;files:Record<string,{size:number;hash:string}>};
export function safeArchiveName(name:string) {
  if(!name||name.includes('\\')||name.startsWith('/')||name.includes(':')||name.split('/').some(p=>p==='..'||p==='.'||!p)||/[\x00-\x1f]/.test(name))throw new DomainError('归档包含不合法路径。');
  return name;
}
export async function writeArchive(filename:string,entries:ArchiveEntry[],context:unknown,options:{signal?:AbortSignal;progress?:(bytes:number)=>void;onWrite?:()=>void}={}) {
  const names=new Set<string>();const manifest:Manifest={format:'second-brain-stream',version:1,context,files:{}};
  for(const entry of entries) {
    safeArchiveName(entry.name);if(names.has(entry.name)||entry.name==='manifest.json')throw new DomainError('归档包含重复路径。');names.add(entry.name);
    manifest.files[entry.name]=await hashFile(entry.filename,options.signal);
  }
  options.onWrite?.();const zip=new yazl.ZipFile();let written=0,created=false;
  const zipStream=zip.outputStream as Readable;
  const destination=createWriteStream(filename,{flags:'wx'});destination.once('open',()=>{created=true;});
  const meter=new Transform({transform(chunk,_enc,cb){written+=chunk.length;options.progress?.(written);cb(null,chunk);}});
  const output=pipeline(zipStream,meter,destination,{signal:options.signal});
  zip.on('error',error=>zipStream.destroy(error));
  try {
    // Inputs must be immutable files (native snapshots and committed blobs).
    for(const e of entries)zip.addFile(e.filename,e.name,{compress:false,forceZip64Format:true});
    zip.addBuffer(Buffer.from(JSON.stringify(manifest)),'manifest.json',{compress:false});zip.end({forceZip64Format:true,comment:''});
    await output;const file=await open(filename,'r+');try{await file.sync();}finally{await file.close();}
    return {bytes:written,manifest};
  } catch(error) { zipStream.destroy();await output.catch(()=>{});if(created)await rm(filename,{force:true});throw error; }
}
/** Extract only to a newly created staging directory; caller switches authoritative state after validation. */
export async function readArchive(filename:string,directory:string,options:{signal?:AbortSignal;maxBytes?:number;maxEntries?:number;progress?:(bytes:number)=>void;onWrite?:()=>void}={}) {
  await mkdir(directory,{recursive:false});
  let zip:yauzl.ZipFile|undefined;const files:Manifest['files']={};let total=0,count=0;
  try {
    zip=await new Promise<yauzl.ZipFile>((resolve,reject)=>yauzl.open(filename,{lazyEntries:true,strictFileNames:true,autoClose:false},(err,value)=>err?reject(err):resolve(value!)));
    const reader=zip;let fatal:unknown;
    const abort=()=>reader.close();options.signal?.addEventListener('abort',abort,{once:true});
    try {
      const next=()=>new Promise<yauzl.Entry|undefined>((resolve,reject)=>{
        const entry=(e:yauzl.Entry)=>{cleanup();resolve(e);},end=()=>{cleanup();resolve(undefined);},error=(e:Error)=>{cleanup();reject(e);},close=()=>{cleanup();reject(new Error('归档读取已中断。'));};
        const cleanup=()=>{reader.off('entry',entry);reader.off('end',end);reader.off('error',error);reader.off('close',close);};
        reader.once('entry',entry);reader.once('end',end);reader.once('error',error);reader.once('close',close);reader.readEntry();
      });
      reader.on('error',e=>{fatal=e;});
      while(true) {
        options.signal?.throwIfAborted();if(fatal)throw fatal;
        const e=await next();if(!e)break;
        const name=safeArchiveName(e.fileName);
        if(Object.hasOwn(files,name)||++count>(options.maxEntries??250_000))throw new DomainError('归档条目重复或超出数量限制。');
        if(((e.externalFileAttributes>>>16)&0xf000)===0xa000)throw new DomainError('归档不允许符号链接。');
        if(!Number.isSafeInteger(e.uncompressedSize)||total+e.uncompressedSize>(options.maxBytes??128*1024**3)||name==='manifest.json'&&e.uncompressedSize>32*1024**2)throw new DomainError('归档展开大小超出限制。');
        const target=path.join(directory,...name.split('/'));await mkdir(path.dirname(target),{recursive:true});
        const stream=await new Promise<import('node:stream').Readable>((resolve,reject)=>reader.openReadStream(e,(err,s)=>err?reject(err):resolve(s!)));
        const hash=createHash('sha256');let size=0;
        const meter=new Transform({transform(chunk:Buffer,_enc,cb){size+=chunk.length;total+=chunk.length;if(size>e.uncompressedSize||total>(options.maxBytes??128*1024**3))return cb(new DomainError('归档大小不符。'));hash.update(chunk);options.progress?.(total);cb(null,chunk);}});
        await pipeline(stream,meter,createWriteStream(target,{flags:'wx'}),{signal:options.signal});
        if(size!==e.uncompressedSize)throw new DomainError('归档文件不完整。');
        files[name]={size,hash:hash.digest('hex')};
      }
    } finally { options.signal?.removeEventListener('abort',abort); }
    const manifest=JSON.parse(await readFile(path.join(directory,'manifest.json'),'utf8')) as Manifest;
    if(manifest.format!=='second-brain-stream'||manifest.version!==1||!manifest.files||typeof manifest.files!=='object')throw new DomainError('归档格式或版本不兼容。');
    const actual=Object.keys(files).filter(n=>n!=='manifest.json');
    if(actual.length!==Object.keys(manifest.files).length)throw new DomainError('清单未完整覆盖归档。');
    for(const name of actual)if(!Object.hasOwn(manifest.files,name)||manifest.files[name].hash!==files[name].hash||manifest.files[name].size!==files[name].size)throw new DomainError(`归档校验失败：${name}`);
    return manifest;
  } catch(error) { zip?.close();await rm(directory,{recursive:true,force:true});throw error; }
  finally { zip?.close(); }
}
