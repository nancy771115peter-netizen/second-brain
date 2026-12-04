import {it,expect} from 'vitest';
import {mkdtemp,rm,writeFile,readFile,readdir} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {ProjectStore} from '../server/storage';
import {WorkspaceStore,nativeDependencies,nativeElements} from '../server/workspace-store';
import * as Y from 'yjs';
import nativeFixture from './fixtures/native-project.json';
it('starts blank; shares stable knowledge with independent notes; restores course structure and moves deleted folders upward',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'second-brain-v2-'));const store=await WorkspaceStore.open(dir);
 const commit=(commands:any[])=>store.commit({...store.native.state(),expectedRevision:store.native.state().revision,commands});
 try{
  expect(Object.keys(store.state().courses)).toHaveLength(0);
  await commit([{kind:'course.create',id:'course-a',title:'线性代数'},{kind:'course.create',id:'course-b',title:'高等代数'},{kind:'folder.upsert',id:'chapter',courseId:'course-a',parentId:null,title:'线性变换',order:0},{kind:'folder.upsert',id:'section',courseId:'course-a',parentId:'chapter',title:'核与像',order:0},{kind:'node.upsert',node:{id:'vector-space',title:'向量空间',type:'concept',summary:''}},{kind:'member.add',id:'ma',courseId:'course-a',nodeId:'vector-space',folderId:'section'},{kind:'member.add',id:'mb',courseId:'course-b',nodeId:'vector-space'},{kind:'member.note',id:'ma'},{kind:'member.note',id:'mb'}]);
  const p=store.state();expect(p.members.ma.noteDocId).not.toBe(p.members.mb.noteDocId);expect(p.nodes['vector-space'].docId).toBe('knowledge-vector-space');
  await commit([{kind:'course.update',id:'course-a',patch:{archived:true}},{kind:'node.upsert',node:{...p.nodes['vector-space'],summary:'共享概要'}},{kind:'course.trash',id:'course-a'}]);
  expect(store.state().nodes['vector-space'].summary).toBe('共享概要');expect(store.state().members.ma.noteDocId).toBe(p.members.ma.noteDocId);
  await commit([{kind:'course.restore',id:'course-a'},{kind:'folder.delete',id:'section'}]);expect(store.state().members.ma.folderId).toBe('chapter');
  await expect(commit([{kind:'folder.upsert',id:'cycle',courseId:'course-b',parentId:'chapter',title:'invalid',order:0}])).rejects.toThrow('不属于');
 }finally{store.close();await rm(dir,{recursive:true,force:true});}
});
it('migrates legacy bytes and identities without loading them at startup; leaves legacy rollback snapshot intact',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'second-brain-migrate-'));let store:WorkspaceStore|undefined;
 try{
  const serialized=JSON.stringify(nativeFixture);await writeFile(path.join(dir,'project.json'),serialized);
  store=await WorkspaceStore.open(dir);const p=store.state();expect(p.id).toBe(nativeFixture.id);expect(Object.keys(p.courses)).toHaveLength(1);expect(p.nodes.kernel.docId).toBe(nativeFixture.nodes.kernel.docId);expect(store.doc(p.nodes.kernel.docId)!.bytes.toString('base64')).toBe(nativeFixture.docs['knowledge-kernel']);const legacy=(await readdir(path.join(dir,'history'))).find(n=>n.startsWith('legacy-before-v2-'))!;expect(await readFile(path.join(dir,'history',legacy),'utf8')).toBe(serialized);await expect(new ProjectStore(dir).read()).rejects.toThrow();
  expect(store.search('理解').items.some(x=>x.nodeId==='kernel')).toBe(true);
  store.close();store=await WorkspaceStore.open(dir);expect(store.native.reads).toBe(0);expect(store.state().id).toBe(p.id);
 }finally{store?.close();await rm(dir,{recursive:true,force:true});}
});
it('scans native images and attachments without walking Yjs text internals',()=>{const doc=new Y.Doc(),block=new Y.Map<any>();block.set('prop:text',new Y.Text('rich text'));block.set('prop:sourceId','native-image');doc.getMap('blocks').set('image',block);expect(nativeDependencies(Y.encodeStateAsUpdate(doc)).assets).toEqual(['native-image']);doc.destroy();});
it('deletes semantic relations and their native connectors atomically, including unopened maps',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'second-brain-delete-connector-'));let s:WorkspaceStore|undefined;
 try{await writeFile(path.join(dir,'project.json'),JSON.stringify(nativeFixture));s=await WorkspaceStore.open(dir);const board=s.state().boards.chapter,edge=board.edges.find(e=>e.relationId==='r1')!;
  await s.commit({...s.native.state(),expectedRevision:s.native.state().revision,commands:[{kind:'relation.delete',id:'r1'}]});expect(s.state().relations.r1).toBeUndefined();expect(s.state().boards.chapter.edges.some(e=>e.relationId==='r1')).toBe(false);
  const doc=new Y.Doc();try{Y.applyUpdate(doc,s.doc(board.docId)!.bytes);expect([...doc.getMap<Y.Map<any>>('blocks').values()].some(b=>nativeElements(b)?.has(edge.elementId))).toBe(false);}finally{doc.destroy();}
  expect(s.native.db.prepare('SELECT count(*) AS n FROM document_history WHERE id=?').get(board.docId)).toEqual({n:1});
 }finally{s?.close();await rm(dir,{recursive:true,force:true});}
});
it('paginates unique knowledge across matching fields and preserves member identities on collision',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'second-brain-search-page-')),s=await WorkspaceStore.open(dir);
 try{const commit=(commands:any[])=>s.commit({...s.native.state(),expectedRevision:s.native.state().revision,commands});await commit([{kind:'course.create',id:'course',title:'课程'}]);for(let start=0;start<60;start+=20)await commit(Array.from({length:20},(_,i)=>({kind:'node.upsert',node:{id:`n-${start+i}`,title:`唯一结果 ${start+i}`,summary:'唯一结果',type:'concept'}})));const first=s.search('唯一结果'),next=s.search('唯一结果',undefined,50);expect(first.total).toBe(60);expect(new Set(first.items.map(i=>i.nodeId)).size).toBe(50);expect(new Set(next.items.map(i=>i.nodeId)).size).toBe(10);await commit([{kind:'member.add',id:'member',courseId:'course',nodeId:'n-0'}]);const before=s.state();await expect(commit([{kind:'member.add',id:'member',courseId:'course',nodeId:'n-1'}])).rejects.toThrow('身份');expect(s.state()).toEqual(before);
 }finally{s.close();await rm(dir,{recursive:true,force:true});}
});
it('updates mapped connector labels, direction and endpoints atomically, removing a mapping when its new endpoint is absent',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'second-brain-relation-edit-'));let s:WorkspaceStore|undefined;try{await writeFile(path.join(dir,'project.json'),JSON.stringify(nativeFixture));s=await WorkspaceStore.open(dir);const commit=(commands:any[])=>s!.commit({...s!.native.state(),expectedRevision:s!.native.state().revision,commands}),edge=s.state().boards.chapter.edges.find(e=>e.relationId==='r1')!;
  await commit([{kind:'relation.upsert',relation:{...s.state().relations.r1,type:'comparison'}}]);let d=new Y.Doc();try{Y.applyUpdate(d,s.doc(s.state().boards.chapter.docId)!.bytes);const element=[...d.getMap<Y.Map<any>>('blocks').values()].map(nativeElements).find(e=>e?.has(edge.elementId))!.get(edge.elementId);expect(element.get('rearEndpointStyle')).toBe('None');expect(String(element.get('text'))).toBe('对比');}finally{d.destroy();}
  await commit([{kind:'node.upsert',node:{id:'outside',title:'图外知识',type:'concept',summary:''}},{kind:'relation.upsert',relation:{...s.state().relations.r1,source:'outside'}}]);expect(s.state().relations.r1.source).toBe('outside');expect(s.state().boards.chapter.edges.some(e=>e.relationId==='r1')).toBe(false);expect(s.state().boards.chapter.refs).toEqual(nativeFixture.boards.chapter.refs);d=new Y.Doc();try{Y.applyUpdate(d,s.doc(s.state().boards.chapter.docId)!.bytes);expect([...d.getMap<Y.Map<any>>('blocks').values()].some(b=>nativeElements(b)?.has(edge.elementId))).toBe(false);}finally{d.destroy();}
 }finally{s?.close();await rm(dir,{recursive:true,force:true});}
});
