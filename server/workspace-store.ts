import { mkdir, readFile, stat, copyFile,readdir } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import * as Y from 'yjs';
import { z } from 'zod';
import { DocumentStore, type DocumentWrite, type DocumentRecord } from './document-store.js';
import { DomainError } from './domain.js';
import { ProjectSchema, relationLabels, type Project } from '../src/shared.js';
import { schemas, Id, type EntityKind, type EntityChange, type WorkspaceState, type WorkspaceCommand, type CommitResponse, type MapV2 } from '../src/model-v2.js';
import { safeFileId, hashFile } from './stream-files.js';
import writeFileAtomic from 'write-file-atomic';

const nativeText=(bytes:Uint8Array)=>{const d=new Y.Doc();try{Y.applyUpdate(d,bytes);return [...d.getMap<any>('blocks').values()].map(b=>b instanceof Y.Map?String(b.get('prop:text')??b.get('prop:latex')??''):'').filter(Boolean).join('\n');}finally{d.destroy();}};
export function nativeElements(block:Y.Map<any>):Y.Map<any>|undefined{const value=block.get('prop:elements');if(!(value instanceof Y.Map))return;return value.get('value') instanceof Y.Map?value.get('value'):value;}
export function nativeDependencies(bytes:Uint8Array) {
 const d=new Y.Doc(),assets=new Set<string>(),documents=new Set<string>();
 try{Y.applyUpdate(d,bytes);const visited=new WeakSet<object>();const visit=(value:any,key='')=>{
   if(value&&typeof value==='object'){if(visited.has(value))return;visited.add(value);}
   if(value instanceof Y.Text)return;
   if(value instanceof Y.Map){for(const [k,v] of value)visit(v,k);}
   else if(value instanceof Y.Array){for(const v of value)visit(v,key);}
   else if(Array.isArray(value)){for(const v of value)visit(v,key);}
   else if(value&&typeof value==='object'&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null)){for(const [k,v] of Object.entries(value))visit(v,k);}
   else if(typeof value==='string'){if(/(^|:)sourceId$/.test(key)&&value)assets.add(value);if(/(^|:)(pageId|docId)$/.test(key)&&value)documents.add(value);}
 };visit(d.getMap('blocks'));return {assets:[...assets],documents:[...documents]};}finally{d.destroy();}
}
export class WorkspaceStore {
 readonly native:DocumentStore;
 private tail:Promise<unknown>=Promise.resolve();
 private constructor(readonly directory:string){this.native=new DocumentStore(path.join(directory,'workspace.sqlite'));
  this.native.db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS search_text USING fts5(id UNINDEXED,courseId UNINDEXED,category UNINDEXED,text,tokenize='trigram');
  CREATE TABLE IF NOT EXISTS search_keys(rowid INTEGER PRIMARY KEY,id TEXT NOT NULL,category TEXT NOT NULL,UNIQUE(id,category));
  INSERT OR IGNORE INTO search_keys(rowid,id,category) SELECT rowid,id,category FROM search_text;
  CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,at TEXT NOT NULL,detail TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS blob_catalog(id TEXT PRIMARY KEY,hash TEXT NOT NULL,size INTEGER NOT NULL);`);
 }
 static async open(directory:string){
  await mkdir(directory,{recursive:true});await mkdir(path.join(directory,'assets'),{recursive:true});await mkdir(path.join(directory,'history'),{recursive:true});
  const store=new WorkspaceStore(directory);
  if(!store.get('settings','project')) {
   let legacy:Project|undefined;
   try{legacy=ProjectSchema.parse(JSON.parse(await readFile(path.join(directory,'project.json'),'utf8'))) as Project;}catch(e:any){if(e.code!=='ENOENT'){store.close();throw e;}}
   try{if(legacy)await store.migrate(legacy);else store.native.db.prepare('INSERT INTO entities VALUES (?,?,?)').run('settings','project',JSON.stringify({id:randomUUID(),schemaVersion:2}));}
   catch(e){store.close();throw e;}
  }
  // Make a migrated directory unreadable to the schema-1 program; rollback uses its preserved copy.
  const guard=()=>writeFileAtomic(path.join(directory,'project.json'),JSON.stringify({schemaVersion:2,migrated:true,rollback:'history/legacy-before-v2-*.json'}),{fsync:true});try{const old=JSON.parse(await readFile(path.join(directory,'project.json'),'utf8'));if(old.schemaVersion===1)await guard();}catch(e:any){if(e.code==='ENOENT')await guard();else{store.close();throw e;}}
  return store;
 }
 serial<T>(fn:()=>Promise<T>|T):Promise<T>{const work=this.tail.then(fn);this.tail=work.catch(()=>{});return work;}
 get(kind:EntityKind,id:string):any{const row=this.native.db.prepare('SELECT json FROM entities WHERE kind=? AND id=?').get(kind,id) as {json:string}|undefined;return row?JSON.parse(row.json):undefined;}
 state():WorkspaceState {
  const meta=this.get('settings','project');const p:WorkspaceState={schemaVersion:2,id:meta.id,missingAttachments:meta.missingAttachments??[],...this.native.state(),courses:{},folders:{},members:{},nodes:{},boards:{},relations:{},resources:{},suggestions:{},batches:{}};
  for(const row of this.native.db.prepare("SELECT kind,id,json FROM entities WHERE kind!='settings'").iterate() as Iterable<{kind:EntityKind;id:string;json:string}>)if(row.kind in p)(p[row.kind as keyof WorkspaceState] as any)[row.id]=JSON.parse(row.json);
  return p;
 }
 private async migrate(legacy:Project) {
  // Preserve the exact legacy file before replacing its entry point with a version guard.
  await copyFile(path.join(this.directory,'project.json'),path.join(this.directory,'history',`legacy-before-v2-${Date.now()}.json`));
  for(const r of Object.values(legacy.resources))if(r.kind==='attachment'){const actual=await hashFile(path.join(this.directory,'assets',safeFileId(r.id)));if(actual.hash!==r.hash)throw new DomainError(`升级前附件校验失败：${r.name}`);}
  const blobs=[] as {id:string;hash:string;size:number}[];for(const id of await readdir(path.join(this.directory,'assets')))blobs.push({id:safeFileId(id),...await hashFile(path.join(this.directory,'assets',id))});
  const sourceProject=legacy.id,courseId=randomUUID(),folderId=randomUUID();
  const changes:EntityChange[]=[{kind:'settings',id:'project',value:{id:legacy.id,schemaVersion:2,migratedFrom:1}},{kind:'courses',id:courseId,value:{id:courseId,sourceProject,title:legacy.course.title,order:0,archived:false}},{kind:'folders',id:folderId,value:{id:folderId,sourceProject,courseId,parentId:null,title:legacy.course.chapter,order:0}}];
  for(const [id,n] of Object.entries(legacy.nodes)){changes.push({kind:'nodes',id,value:{...n,sourceProject}},{kind:'members',id:`${courseId}_${id}`,value:{id:`${courseId}_${id}`,sourceProject,courseId,nodeId:id,folderId,order:changes.length}});}
  for(const [id,b] of Object.entries(legacy.boards))changes.push({kind:'boards',id,value:{...b,sourceProject,courseId,folderId,order:changes.length}});
  for(const kind of ['relations','resources'] as const)for(const [id,v] of Object.entries(legacy[kind]))changes.push({kind,id,value:{...v,sourceProject}});
  for(const [id,s] of Object.entries(legacy.suggestions))changes.push({kind:'suggestions',id,value:{...s,needsReanalysis:['pending','deferred'].includes(s.status)}});
  const documents:DocumentWrite[]=[];
  for(const [id,encoded] of Object.entries(legacy.docs)) {
   if(id==='__collection')continue;
   const n=Object.values(legacy.nodes).find(n=>n.docId===id),b=Object.values(legacy.boards).find(b=>b.docId===id);
   if(!n&&!b)throw new DomainError('旧库含未登记的原生文档，升级未切换。');
   documents.push({id,kind:n?'knowledge':'board',ownerId:(n??b)!.id,generation:1,expectedRevision:0,bytes:Buffer.from(encoded,'base64')});
  }
  for(const item of [...Object.values(legacy.nodes),...Object.values(legacy.boards)])if(legacy.docs.__collection&&!legacy.docs[item.docId])throw new DomainError('旧库缺少原生文档，升级未切换。');
  this.native.db.transaction(()=>{
   this.native.commit({expectedRevision:0,epoch:1,documents,entities:changes.map(c=>({kind:c.kind,id:c.id,value:c.value}))});
   this.native.db.prepare('INSERT INTO events(at,detail) VALUES (?,?)').run(new Date().toISOString(),JSON.stringify({migration:1,legacyRevision:legacy.revision,audit:legacy.audit,collection:legacy.docs.__collection}));
   this.reindexChanges(changes,documents);
   for(const blob of blobs)this.native.db.prepare('INSERT OR IGNORE INTO blob_catalog VALUES (?,?,?)').run(blob.id,blob.hash,blob.size);
  }).immediate();
 }
 reindexChanges(changes:EntityChange[],documents:DocumentWrite[]) {
  const db=this.native.db,lookup=db.prepare('SELECT rowid FROM search_keys WHERE id=? AND category=?'),removeRow=db.prepare('DELETE FROM search_text WHERE rowid=?'),key=db.prepare('INSERT OR IGNORE INTO search_keys(id,category) VALUES (?,?)'),insertRow=db.prepare('INSERT INTO search_text(rowid,id,courseId,category,text) VALUES (?,?,?,?,?)');
  const remove={run:(id:string,category:string)=>{const found=lookup.get(id,category) as {rowid:number}|undefined;if(found)removeRow.run(found.rowid);}};
  const insert={run:(id:string,courseId:string,category:string,text:string)=>{key.run(id,category);const found=lookup.get(id,category) as {rowid:number};insertRow.run(found.rowid,id,courseId,category,text);}};
  for(const c of changes)if(c.kind==='nodes'||c.kind==='resources'){
   remove.run(c.id,c.kind);if(c.value){const v=c.value as any;insert.run(c.id,'',c.kind,c.kind==='nodes'?`${v.title}\n${v.summary}`:`${v.name}\n${v.note??''}`);}
  }
  for(const d of documents){remove.run(d.id,'document');let courseId='';if(d.kind==='course-note'){const m=this.get('members',d.ownerId);courseId=m?.courseId??'';}insert.run(d.id,courseId,'document',nativeText(d.bytes));}
 }
 async commit(input:{expectedRevision:number;epoch:number;commands:WorkspaceCommand[];documents?:DocumentWrite[]}):Promise<CommitResponse> {return this.serial(async()=>{
  if(input.commands.length>100)throw new DomainError('单次操作过多。');
  return this.native.db.transaction(()=>{
   const p=this.state(),changes:EntityChange[]=[],documents=input.documents??[];if(p.epoch!==input.epoch)throw new DomainError('编辑会话已经失效，请保留草稿并重新载入。',409,'STALE_SESSION');if(p.revision!==input.expectedRevision)throw new DomainError('项目已被其他窗口更新。',409,'REVISION_CONFLICT');
   const change=(kind:EntityKind,id:string,value:any)=>{Id.parse(id);if(value&&kind in schemas)value=(schemas as any)[kind].parse(value);(p as any)[kind]??={};if(value===null)delete (p as any)[kind][id];else (p as any)[kind][id]=value;const old=changes.find(c=>c.kind===kind&&c.id===id);if(old)old.value=value;else changes.push({kind,id,value});};
   const course=(id:string)=>{const c=p.courses[id];if(!c||c.deletedAt)throw new DomainError('课程不存在或已在回收站。');return c;};
   const node=(id:string)=>{const n=p.nodes[id];if(!n||n.deletedAt)throw new DomainError('知识不存在或已删除。');return n;};
   const folder=(courseId:string,id:string|null)=>{if(id!==null&&(!p.folders[id]||p.folders[id].courseId!==courseId))throw new DomainError('目录不属于当前课程。');};
   const editNativeBoard=(board:MapV2,edit:(blocks:Y.Map<Y.Map<any>>)=>boolean)=>{const pending=documents.find(d=>d.id===board.docId),saved=this.doc(board.docId),snapshot=pending??saved;if(!snapshot)return;const native=new Y.Doc();try{Y.applyUpdate(native,snapshot.bytes);if(!edit(native.getMap<Y.Map<any>>('blocks')))return;const bytes=Y.encodeStateAsUpdate(native);if(pending)pending.bytes=bytes;else documents.push({id:board.docId,kind:'board',ownerId:board.id,generation:saved!.generation,expectedRevision:saved!.revision,bytes});}finally{native.destroy();}};
   const at=new Date().toISOString();
   for(const a of input.commands)switch(a.kind){
    case 'course.create':if(p.courses[a.id])throw new DomainError('课程身份已经存在。');change('courses',a.id,{id:a.id,sourceProject:p.id,title:a.title,order:Object.keys(p.courses).length,archived:false});break;
    case 'course.update':{const c=course(a.id);change('courses',a.id,{...c,...z.object({title:z.string().optional(),order:z.number().optional(),archived:z.boolean().optional()}).parse(a.patch)});break;}
    case 'course.trash':change('courses',a.id,{...course(a.id),deletedAt:at});break;
    case 'course.restore':{const c=p.courses[a.id];if(!c)throw new DomainError('课程不存在。');change('courses',a.id,{...c,deletedAt:undefined});break;}
    case 'folder.upsert':{course(a.courseId);folder(a.courseId,a.parentId);if(a.id===a.parentId)throw new DomainError('不能移动到自身。');if(a.parentId&&p.folders[a.parentId]?.parentId)throw new DomainError('只支持章节和小节两层目录。');if(a.parentId&&Object.values(p.folders).some(f=>f.parentId===a.id))throw new DomainError('含小节的章节不能移到另一个章节内。');const old=p.folders[a.id];if(old&&old.courseId!==a.courseId)throw new DomainError('不能跨课程移动目录。');change('folders',a.id,{...a,sourceProject:old?.sourceProject??p.id});break;}
    case 'folder.delete':{const f=p.folders[a.id];if(!f)throw new DomainError('目录不存在。');for(const child of Object.values(p.folders).filter(x=>x.parentId===f.id))change('folders',child.id,{...child,parentId:f.parentId});for(const m of Object.values(p.members).filter(x=>x.folderId===f.id))change('members',m.id,{...m,folderId:f.parentId});for(const b of Object.values(p.boards).filter(x=>x.folderId===f.id))change('boards',b.id,{...b,folderId:f.parentId});change('folders',a.id,null);break;}
    case 'node.upsert':{const old=p.nodes[a.node.id];if(old?.deletedAt)throw new DomainError('请先恢复知识。');change('nodes',a.node.id,{...a.node,sourceProject:old?.sourceProject??p.id,docId:old?.docId??`knowledge-${a.node.id}`,revision:(old?.revision??0)+1});break;}
    case 'node.trash':change('nodes',a.id,{...node(a.id),deletedAt:at,revision:node(a.id).revision+1});break;
    case 'node.restore':{const n=p.nodes[a.id];if(!n)throw new DomainError('知识不存在。');change('nodes',a.id,{...n,deletedAt:undefined,revision:n.revision+1});break;}
    case 'member.add':{course(a.courseId);node(a.nodeId);folder(a.courseId,a.folderId??null);const old=Object.values(p.members).find(m=>m.courseId===a.courseId&&m.nodeId===a.nodeId);if(p.members[a.id]&&p.members[a.id].id!==old?.id)throw new DomainError('课程成员身份已经被其他引用使用。');change('members',old?.id??a.id,{...old,id:old?.id??a.id,sourceProject:old?.sourceProject??p.id,courseId:a.courseId,nodeId:a.nodeId,folderId:a.folderId??null,order:a.order??old?.order??Object.keys(p.members).length,removedAt:undefined});break;}
    case 'member.remove':{const m=p.members[a.id];if(!m)throw new DomainError('课程引用不存在。');change('members',a.id,{...m,removedAt:at});break;}
    case 'member.note':{const m=p.members[a.id];if(!m||m.removedAt)throw new DomainError('课程引用不存在。');course(m.courseId);change('members',a.id,{...m,noteDocId:m.noteDocId??`note-${createHash('sha256').update(`${m.sourceProject}:${m.id}`).digest('hex')}`});break;}
    case 'board.create':{course(a.courseId);folder(a.courseId,a.folderId??null);if(p.boards[a.id])throw new DomainError('地图已存在。');change('boards',a.id,{id:a.id,sourceProject:p.id,courseId:a.courseId,folderId:a.folderId??null,title:a.title,order:Object.keys(p.boards).length,docId:`board-${a.id}`,refs:[],edges:[]});break;}
    case 'board.update':{const b=p.boards[a.id];if(!b)throw new DomainError('地图不存在。');course(b.courseId);if(a.patch.folderId!==undefined)folder(b.courseId,a.patch.folderId);const next={...b,...z.object({title:z.string().optional(),order:z.number().optional(),folderId:Id.nullable().optional(),refs:schemas.boards.shape.refs.optional(),edges:schemas.boards.shape.edges.optional(),viewport:schemas.boards.shape.viewport}).parse(a.patch)};for(const ref of next.refs){if(b.refs.some(old=>old.blockId===ref.blockId&&old.nodeId===ref.nodeId)&&p.nodes[ref.nodeId])continue;node(ref.nodeId);if(!Object.values(p.members).some(m=>m.courseId===b.courseId&&m.nodeId===ref.nodeId&&!m.removedAt))throw new DomainError('请先将知识引用到本课程。');}for(const e of next.edges)if(!p.relations[e.relationId])throw new DomainError('关系不存在。');change('boards',a.id,next);break;}
    case 'relation.upsert':{const r=schemas.relations.parse({...a.relation,sourceProject:p.relations[a.relation.id]?.sourceProject??p.id});node(r.source);node(r.target);if(r.source===r.target)throw new DomainError('关系两端必须不同。');const symmetric=['comparison','error_association'].includes(r.type);if(Object.values(p.relations).some(x=>x.id!==r.id&&x.type===r.type&&(x.source===r.source&&x.target===r.target||symmetric&&x.source===r.target&&x.target===r.source)))throw new DomainError('关系已经存在。');change('relations',r.id,r);for(const board of Object.values(p.boards))if(board.edges.some(e=>e.relationId===r.id)){const source=board.refs.find(ref=>ref.nodeId===r.source),target=board.refs.find(ref=>ref.nodeId===r.target);editNativeBoard(board,blocks=>{let changed=false;for(const b of blocks.values()){const elements=nativeElements(b);if(!elements)continue;for(const edge of board.edges.filter(e=>e.relationId===r.id)){const element=elements.get(edge.elementId);if(!(element instanceof Y.Map))continue;if(!source||!target){elements.delete(edge.elementId);changed=true;continue;}for(const [key,value] of Object.entries({source:{...element.get('source'),id:source.blockId},target:{...element.get('target'),id:target.blockId},frontEndpointStyle:'None',rearEndpointStyle:symmetric?'None':'Arrow'}))if(JSON.stringify(element.get(key))!==JSON.stringify(value)){element.set(key,value);changed=true;}const label=relationLabels[r.type],text=element.get('text');if(String(text??'')!==label){if(text instanceof Y.Text){text.delete(0,text.length);text.insert(0,label);}else element.set('text',new Y.Text(label));changed=true;}}}return changed;});if(!source||!target)change('boards',board.id,{...board,edges:board.edges.filter(e=>e.relationId!==r.id)});}
     for(const id of new Set([r.source,r.target]))change('nodes',id,{...node(id),revision:node(id).revision+1});break;}
    case 'relation.delete':{const relation=p.relations[a.id];if(relation)for(const id of new Set([relation.source,relation.target]))if(p.nodes[id])change('nodes',id,{...p.nodes[id],revision:p.nodes[id].revision+1});change('relations',a.id,null);for(const b of Object.values(p.boards))if(b.edges.some(e=>e.relationId===a.id)){
     editNativeBoard(b,blocks=>{let changed=false;for(const block of blocks.values()){const elements=nativeElements(block);if(elements)for(const edge of b.edges.filter(e=>e.relationId===a.id))if(elements.has(edge.elementId)){elements.delete(edge.elementId);changed=true;}}return changed;});
     change('boards',b.id,{...b,edges:b.edges.filter(e=>e.relationId!==a.id)});
    }break;}
    case 'resource.add':{node(a.resource.nodeId);if(p.resources[a.resource.id])throw new DomainError('资料身份已经存在，不能覆盖。');const r=schemas.resources.parse({...a.resource,sourceProject:p.id});if(r.kind==='link'&&!/^https?:\/\//i.test(r.url??''))throw new DomainError('链接须使用 http 或 https。');if(r.kind==='attachment'){const blob=this.native.db.prepare('SELECT * FROM blob_catalog WHERE id=?').get(r.id) as any;if(!blob||blob.hash!==r.hash||blob.size!==r.size)throw new DomainError('附件尚未耐久保存或清单不符。');}change('resources',r.id,r);change('nodes',r.nodeId,{...node(r.nodeId),revision:node(r.nodeId).revision+1});break;}
    case 'resource.delete':{const r=p.resources[a.id];change('resources',a.id,null);if(r&&p.nodes[r.nodeId])change('nodes',r.nodeId,{...p.nodes[r.nodeId],revision:p.nodes[r.nodeId].revision+1});break;}
    case 'suggestions.import':{
     const raw=a.bundle;if(raw?.suggestions?.length>100)throw new DomainError('单批建议不能超过 100 条。');
     const bundle=z.object({schemaVersion:z.literal(2),projectId:Id,courseId:Id,batchId:Id,suggestions:z.array(z.object({id:Id,nodeId:Id,baseRevision:z.number().int().nonnegative(),kind:z.enum(['update_summary','append_note','add_relation']),summary:z.string().max(3000).optional(),text:z.string().max(20000).optional(),targetId:Id.optional(),relationType:z.string().optional(),reason:z.string().min(1).max(5000),evidence:z.string().max(5000).default('')})).max(100)}).parse(raw);
     const batch=p.batches[bundle.batchId];if(bundle.projectId!==p.id||!batch||batch.courseId!==bundle.courseId||batch.projectId!==p.id)throw new DomainError('建议的项目、课程或分析批次不匹配，请重新导出分析。');
     for(const s of bundle.suggestions){if(!batch.nodes[s.nodeId]||batch.nodes[s.nodeId].revision!==s.baseRevision)throw new DomainError('建议知识或基准不属于该批次。');if(s.kind==='update_summary'&&s.summary===undefined||s.kind==='append_note'&&(!s.text||!batch.nodes[s.nodeId].noteDocId)||s.kind==='add_relation'&&(!s.targetId||!p.nodes[s.targetId]||!batch.nodes[s.targetId]||!s.relationType))throw new DomainError('候选内容或目标范围不完整。');const id=createHash('sha256').update(`${bundle.batchId}:${s.id}`).digest('hex');if(!p.suggestions[id])change('suggestions',id,{...s,id,batchId:bundle.batchId,projectId:p.id,courseId:bundle.courseId,status:'pending',importedAt:at});}
     break;
    }
    case 'suggestion.review':{
     const s=p.suggestions[a.id];if(!s||['accepted','rejected'].includes(s.status))throw new DomainError('建议不存在或已经完成审核。');const status=z.enum(['accepted','rejected','deferred']).parse(a.status);
     if(status==='accepted'){
      const n=node(s.nodeId),batch=p.batches[s.batchId];if(s.needsReanalysis||!batch||s.projectId!==p.id||batch.courseId!==s.courseId||n.revision!==s.baseRevision)throw new DomainError('建议来源或基线已失效，请重新分析。',409);
      course(s.courseId);const currentMember=Object.values(p.members).find(m=>m.courseId===s.courseId&&m.nodeId===n.id&&!m.removedAt);if(!currentMember)throw new DomainError('知识已移出分析课程，请重新分析。',409);const baseline=batch.nodes[n.id],currentNote=currentMember.noteDocId?this.doc(currentMember.noteDocId):undefined;
      if(currentNote?.id!==baseline.noteDocId||currentNote?.revision!==baseline.noteRevision||currentNote?.generation!==baseline.noteGeneration)throw new DomainError('本课笔记已变化，请重新分析。',409);
      if(s.kind==='update_summary')change('nodes',n.id,{...n,summary:s.summary,revision:n.revision+1});
      else if(s.kind==='append_note'){
       const baseline=batch.nodes[n.id],m=Object.values(p.members).find(m=>m.courseId===s.courseId&&m.nodeId===n.id&&!m.removedAt);const d=m?.noteDocId?this.doc(m.noteDocId):undefined;
       if(!d||d.id!==baseline.noteDocId||d.revision!==baseline.noteRevision||d.generation!==baseline.noteGeneration)throw new DomainError('本课笔记已变化，请重新分析。',409);
       const native=new Y.Doc();try{Y.applyUpdate(native,d.bytes);const blocks=native.getMap<Y.Map<any>>('blocks');const paragraph=[...blocks.values()].find(b=>b.get('sys:flavour')==='affine:paragraph');if(!paragraph)throw new DomainError('笔记暂无可追加的段落，请先编辑笔记。');const text=paragraph.get('prop:text');if(!(text instanceof Y.Text))throw new DomainError('笔记段落类型不兼容。');text.insert(text.length,`\n${s.text}`);documents.push({id:d.id,kind:d.kind,ownerId:d.ownerId,generation:d.generation,expectedRevision:d.revision,bytes:Y.encodeStateAsUpdate(native)});}finally{native.destroy();}
      }else {const r=schemas.relations.parse({id:randomUUID(),sourceProject:p.id,source:n.id,target:s.targetId,type:s.relationType,description:s.reason});node(r.target);if(r.source===r.target||Object.values(p.relations).some(x=>x.type===r.type&&(x.source===r.source&&x.target===r.target||['comparison','error_association'].includes(r.type)&&x.source===r.target&&x.target===r.source)))throw new DomainError('关系端点无效或已存在。');change('relations',r.id,r);change('nodes',n.id,{...n,revision:n.revision+1});}
     }
     change('suggestions',a.id,{...s,status,reviewedAt:at});break;
    }
    default:throw new DomainError(`不支持的操作：${a.kind}`);
   }
   const allowed=new Map<string,{kind:DocumentWrite['kind'];ownerId:string}>();
   for(const n of Object.values(p.nodes))allowed.set(n.docId,{kind:'knowledge',ownerId:n.id});for(const b of Object.values(p.boards))allowed.set(b.docId,{kind:'board',ownerId:b.id});for(const m of Object.values(p.members))if(m.noteDocId)allowed.set(m.noteDocId,{kind:'course-note',ownerId:m.id});
   for(const d of documents){const owner=allowed.get(d.id);if(!owner||owner.kind!==d.kind||owner.ownerId!==d.ownerId)throw new DomainError('原生文档身份或所有者不符。');if(d.kind==='knowledge'){const n=p.nodes[d.ownerId];if(n.deletedAt)throw new DomainError('不能编辑已删除知识。');const native=new Y.Doc();let title=n.title;try{Y.applyUpdate(native,d.bytes);const root=[...native.getMap<Y.Map<any>>('blocks').values()].find(b=>b instanceof Y.Map&&b.get('sys:flavour')==='affine:page');if(root?.get('prop:title')!==undefined)title=String(root.get('prop:title'));}finally{native.destroy();}change('nodes',n.id,{...n,title,revision:n.revision+1});}}
   const commit=this.native.commit({expectedRevision:input.expectedRevision,epoch:input.epoch,documents,entities:changes.filter(c=>c.value!==null).map(c=>({kind:c.kind,id:c.id,value:c.value}))});
   for(const c of changes)if(c.value===null)this.native.db.prepare('DELETE FROM entities WHERE kind=? AND id=?').run(c.kind,c.id);
   this.reindexChanges(changes,documents);
   this.native.db.prepare('INSERT INTO events(at,detail) VALUES (?,?)').run(at,JSON.stringify({revision:commit.revision,commands:input.commands}));
   const saved:CommitResponse['documents']={};for(const d of documents){const stored=this.native.read(d.id)!;saved[d.id]={revision:stored.revision,generation:stored.generation};}
   return {...commit,changes,documents:saved};
  }).immediate();
 });}
 doc(id:string) {Id.parse(id);return this.native.read(id);}
 async analysis(courseId:string,nodeIds:string[]){return this.serial(()=>{
  const p=this.state();if(!p.courses[courseId]||p.courses[courseId].deletedAt)throw new DomainError('请选择课程。');
  if(nodeIds.length>100)throw new DomainError('每次最多分析 100 个知识。');
  const ids=new Set(Object.values(p.members).filter(m=>m.courseId===courseId&&!m.removedAt).map(m=>m.nodeId));
  const nodes=nodeIds.map(id=>{const n=p.nodes[id];if(!ids.has(id)||!n||n.deletedAt)throw new DomainError('知识不属于分析课程。');const member=Object.values(p.members).find(m=>m.courseId===courseId&&m.nodeId===id&&!m.removedAt)!;const body=this.doc(n.docId),note=member.noteDocId?this.doc(member.noteDocId):undefined;const nativeAssets=(d:DocumentRecord|undefined)=>d?nativeDependencies(d.bytes).assets.map(id=>({id,...this.native.db.prepare('SELECT hash,size FROM blob_catalog WHERE id=?').get(id) as any})):[];return {...n,sharedBody:body?nativeText(body.bytes):'',courseNote:note?nativeText(note.bytes):'',resources:Object.values(p.resources).filter(r=>r.nodeId===n.id),sharedNativeAssets:nativeAssets(body),courseNoteAssets:nativeAssets(note),noteDocId:note?.id,noteRevision:note?.revision,noteGeneration:note?.generation};});
  const batch={id:randomUUID(),projectId:p.id,courseId,revision:p.revision,at:new Date().toISOString(),nodes:Object.fromEntries(nodes.map(n=>[n.id,{revision:n.revision,noteDocId:n.noteDocId,noteRevision:n.noteRevision,noteGeneration:n.noteGeneration}]))};
  this.native.commit({expectedRevision:p.revision,epoch:p.epoch,documents:[],entities:[{kind:'batches',id:batch.id,value:batch}]});
  return {schemaVersion:2,projectId:p.id,courseId,batchId:batch.id,course:p.courses[courseId],nodes,relations:Object.values(p.relations).filter(r=>nodeIds.includes(r.source)||nodeIds.includes(r.target)),instructions:'共享正文影响所有引用课程；courseNote 仅属于本课。返回候选 JSON，由用户审核后才生效。update_summary 完善概要，append_note 追加本课笔记，add_relation 建立语义关系。保留项目、课程、批次、知识身份和基准。',responseExample:{schemaVersion:2,projectId:p.id,courseId,batchId:batch.id,suggestions:[{id:'candidate-1',nodeId:nodes[0]?.id,baseRevision:nodes[0]?.revision,kind:'update_summary',summary:'候选概要',reason:'修改理由',evidence:''}]}};
 });}
 search(query:string,courseId?:string,offset=0) {
  const p=this.state(),scope=new Set(Object.values(p.members).filter(m=>m.courseId===courseId&&!m.removedAt).map(m=>m.nodeId));
  const nodesByDoc=new Map(Object.values(p.nodes).map(n=>[n.docId,n.id])),membersByDoc=new Map(Object.values(p.members).filter(m=>m.noteDocId).map(m=>[m.noteDocId!,m]));
  // LIKE verifies short Chinese terms as well as the FTS trigram index for longer queries.
  const rows=this.native.db.prepare('SELECT id,courseId,category,substr(text,1,280) AS snippet FROM search_text WHERE text LIKE ? ESCAPE \'\\\'').all(`%${query.replace(/[\\%_]/g,'\\$&')}%`) as any[];
  const results=[] as any[];for(const row of rows){let nodeId=row.category==='nodes'?row.id:row.category==='resources'?p.resources[row.id]?.nodeId:nodesByDoc.get(row.id);let member;if(row.category==='document'&&!nodeId){member=membersByDoc.get(row.id);nodeId=member?.nodeId;}if(!nodeId||p.nodes[nodeId]?.deletedAt||member&&(member.removedAt||p.courses[member.courseId]?.deletedAt)||courseId&&!scope.has(nodeId)||courseId&&member?.courseId&&member.courseId!==courseId)continue;results.push({...row,nodeId,title:p.nodes[nodeId].title,courseId:member?.courseId??null});}
  const unique=[...new Set(results.map(r=>r.nodeId))],page=new Set(unique.slice(offset,offset+50));return {total:unique.length,items:results.filter(r=>page.has(r.nodeId))};
 }
 close(){this.native.close();}
}
