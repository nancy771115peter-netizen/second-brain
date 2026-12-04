import { it, expect } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import Database from 'better-sqlite3';
import { DocumentStore, type DocumentWrite } from '../server/document-store';
const bytes=(text:string)=>{const doc=new Y.Doc();doc.getText('body').insert(0,text);const result=Y.encodeStateAsUpdate(doc);doc.destroy();return result;};
it('durably saves all three document kinds, queries one body, and recovers after close',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'second-brain-sqlite-'));let store:DocumentStore|undefined;
 try{
  store=await DocumentStore.open(dir);
  const documents=['knowledge','board','course-note'].map((kind,i)=>({id:`doc-${i}`,kind,ownerId:`owner-${i}`,generation:1,expectedRevision:0,bytes:bytes(kind)})) as DocumentWrite[];
  store.commit({expectedRevision:0,epoch:1,documents});
  expect(store.db.pragma('synchronous',{simple:true})).toBe(2);
  expect(store.db.pragma('journal_mode',{simple:true})).toBe('wal');
  const saved=store.read('doc-2')!;expect(saved.bytes).toEqual(Buffer.from(documents[2].bytes));expect(store.reads).toBe(1);
  await store.snapshot(path.join(dir,'snapshot.sqlite'));
  const snapshot=new Database(path.join(dir,'snapshot.sqlite'),{readonly:true});expect(snapshot.prepare('SELECT count(*) AS n FROM documents').get()).toEqual({n:3});snapshot.close();
  store.close();store=await DocumentStore.open(dir);expect(store.read('doc-0')!.bytes).toEqual(Buffer.from(documents[0].bytes));expect(store.state()).toEqual({revision:1,epoch:1});
 }finally{store?.close();await rm(dir,{recursive:true,force:true});}
});
it('atomically rejects conflicting, invalid and failed transactions and preserves exact replaced history',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'second-brain-epoch-'));const store=await DocumentStore.open(dir);
 try{
  const document:DocumentWrite={id:'shared-body',kind:'knowledge',ownerId:'shared',generation:1,expectedRevision:0,bytes:bytes('before')};
  store.commit({expectedRevision:0,epoch:1,documents:[document]});
  expect(()=>store.commit({expectedRevision:0,epoch:1,documents:[]})).toThrow('其他窗口');
  expect(()=>store.commit({expectedRevision:1,epoch:1,documents:[{...document,expectedRevision:1,bytes:bytes('should rollback')}],entities:[{kind:'broken',id:'broken',value:1n}]})).toThrow();
  expect(store.state().revision).toBe(1);expect(store.read(document.id)!.bytes).toEqual(Buffer.from(document.bytes));
  store.replace(document.id,bytes('chosen import'),1,1);
  expect(()=>store.commit({expectedRevision:2,epoch:1,documents:[]})).toThrow('失效');
  expect(()=>store.commit({expectedRevision:2,epoch:2,documents:[{...document,expectedRevision:1}]})).toThrow('旧编辑器');
  const selected=new Y.Doc();Y.applyUpdate(selected,store.read(document.id)!.bytes);expect(selected.getText('body').toString()).toBe('chosen import');selected.destroy();
  expect(store.db.prepare('SELECT count(*) AS n FROM document_history').get()).toEqual({n:1});
 }finally{store.close();await rm(dir,{recursive:true,force:true});}
});
