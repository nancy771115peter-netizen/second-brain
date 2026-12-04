import { it, expect } from 'vitest';
import { Readable } from 'node:stream';
import { mkdtemp, rm, writeFile, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';import os from 'node:os';
import { storeStream } from '../server/stream-files';
import { readArchive, writeArchive } from '../server/stream-archive';
it('streams immutable uploads and cleans failed and cancelled partial writes',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'second-brain-stream-'));
 try{
  await storeStream(dir,'asset',Readable.from([Buffer.from('native asset')]));
  await expect(storeStream(dir,'asset',Readable.from([Buffer.from('different')]))).rejects.toThrow('未覆盖');
  await expect(storeStream(dir,'too-large',Readable.from([Buffer.alloc(64)]),{limit:32})).rejects.toThrow('500 MB');
  const controller=new AbortController();controller.abort();await expect(storeStream(dir,'cancelled',Readable.from(['x']),{signal:controller.signal})).rejects.toThrow();
  expect(await readdir(dir)).toEqual(['asset']);expect((await readFile(path.join(dir,'asset'))).toString()).toBe('native asset');
 }finally{await rm(dir,{recursive:true,force:true});}
});
it('streams ZIP64 and verifies every extracted hash; failed extraction leaves no staging directory',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'second-brain-zip64-'));
 try{
  const input=path.join(dir,'input');await writeFile(input,'原生正文与补充笔记');
  const archive=path.join(dir,'backup.zip');await writeArchive(archive,[{name:'docs/native.bin',filename:input}],{revision:12});
  const manifest=await readArchive(archive,path.join(dir,'restore'));expect(manifest.context).toEqual({revision:12});expect((await readFile(path.join(dir,'restore/docs/native.bin'))).toString()).toBe('原生正文与补充笔记');
  await expect(readArchive(archive,path.join(dir,'rejected'),{maxBytes:4})).rejects.toThrow('大小');expect(await readdir(dir)).not.toContain('rejected');
  await expect(writeArchive(path.join(dir,'bad.zip'),[{name:'../escape',filename:input}],{})).rejects.toThrow('路径');
 }finally{await rm(dir,{recursive:true,force:true});}
});
