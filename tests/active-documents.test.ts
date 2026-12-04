import {it,expect} from 'vitest';
import {Schema} from '@blocksuite/store';
import * as Y from 'yjs';
import {mkdtemp,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {ActiveDocuments,type ActiveSnapshot} from '../src/active-documents';
import {DocumentStore,type DocumentKind} from '../server/document-store';

it('batches all three changed native document kinds in one durable transaction and retries atomically after failure',async()=>{
 const directory=await mkdtemp(path.join(os.tmpdir(),'second-brain-active-batch-')),storage=await DocumentStore.open(directory);
 const kinds:Record<string,DocumentKind>={body:'knowledge',map:'board',note:'course-note'};let fail=true,calls=0;
 const pool=new ActiveDocuments({projectId:'project',schema:new Schema(),retainIdle:true,
  load:async id=>{const d=storage.read(id);return d?{...d,bytes:d.bytes}:{id,generation:1,revision:0,bytes:new Uint8Array([0,0])};},
  saveBatch:async snapshots=>{calls++;if(fail)throw new Error('disk unavailable');storage.commit({...storage.state(),expectedRevision:storage.state().revision,documents:snapshots.map(d=>({...d,kind:kinds[d.id],ownerId:d.id,expectedRevision:d.revision}))});return Object.fromEntries(snapshots.map(d=>[d.id,{revision:storage.read(d.id)!.revision}]));}
 });
 try{
  const leases=await Promise.all(Object.keys(kinds).map(id=>pool.acquire(id)));for(const lease of leases)lease.doc.spaceDoc.getText('body').insert(0,lease.doc.id);
  await expect(pool.flush()).rejects.toThrow('disk unavailable');expect(storage.list()).toHaveLength(0);expect(pool.hasDirty).toBe(true);
  fail=false;await pool.flush();expect(calls).toBe(2);expect(storage.state().revision).toBe(1);expect(storage.list()).toHaveLength(3);expect(pool.hasDirty).toBe(false);
  for(const lease of leases)await lease.release();expect(pool.size).toBe(3);await pool.flush();expect(calls).toBe(2);
 }finally{for(const id of pool.ids)pool.invalidate(id);storage.close();await rm(directory,{recursive:true,force:true});}
});

it('keeps edits made during an in-flight save dirty until a second acknowledgement and does not duplicate concurrent flushes',async()=>{
 let finish:((v:Record<string,{revision:number}>)=>void)|undefined,calls=0;const captured:ActiveSnapshot[][]=[];
 const pool=new ActiveDocuments({projectId:'project',schema:new Schema(),retainIdle:true,load:async id=>({id,generation:1,revision:0,bytes:new Uint8Array([0,0])}),saveBatch:async values=>{calls++;captured.push(values);if(calls===1)return new Promise(resolve=>{finish=resolve;});return Object.fromEntries(values.map(v=>[v.id,{revision:v.revision+1}]));}});
 try{
  const lease=await pool.acquire('body');lease.doc.spaceDoc.getText('body').insert(0,'first');const first=pool.flush(),second=pool.flush();await Promise.resolve();expect(calls).toBe(1);expect(pool.isSaving).toBe(true);
  lease.doc.spaceDoc.getText('body').insert(5,' second');expect(pool.hasDirty).toBe(true);finish!({body:{revision:1}});await Promise.all([first,second]);expect(calls).toBe(2);expect(pool.hasDirty).toBe(false);expect(pool.isSaving).toBe(false);
  const doc=new Y.Doc();Y.applyUpdate(doc,captured[1][0].bytes);expect(doc.getText('body').toString()).toBe('first second');doc.destroy();expect(captured[1][0].revision).toBe(1);await lease.release();
 }finally{for(const id of pool.ids)pool.invalidate(id);}
});

it('reuses bounded idle docs and evicts their native collections without ever invoking a save after invalidation',async()=>{
 const reads:string[]=[],writes:string[]=[];const pool=new ActiveDocuments({projectId:'project',schema:new Schema(),retainIdle:true,limit:2,load:async id=>{reads.push(id);return {id,generation:1,revision:0,bytes:new Uint8Array([0,0])};},saveBatch:async values=>{writes.push(...values.map(v=>v.id));return Object.fromEntries(values.map(v=>[v.id,{revision:1}]));}});
 try{const a=await pool.acquire('a');await a.release();const again=await pool.acquire('a');expect(again.doc).toBe(a.doc);await again.release();const b=await pool.acquire('b');await b.release();const c=await pool.acquire('c');expect(pool.size).toBe(2);expect(pool.ids).not.toContain('a');pool.invalidate('c');c.doc.spaceDoc.getText('body').insert(0,'late cleanup');await c.release();await pool.flush();expect(writes).toEqual([]);expect(reads).toEqual(['a','b','c']);}finally{for(const id of pool.ids)pool.invalidate(id);}
});
