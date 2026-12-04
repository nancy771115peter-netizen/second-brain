import {mkdtemp,mkdir,readFile,writeFile,readdir,stat,copyFile,rm} from 'node:fs/promises';
import {createReadStream,readFileSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import * as Y from 'yjs';
import {WorkspaceStore,nativeDependencies,nativeElements} from './workspace-store.js';
import {DocumentStore,type DocumentRecord,type DocumentWrite} from './document-store.js';
import {DomainError} from './domain.js';
import {readArchive,writeArchive,type ArchiveEntry} from './stream-archive.js';
import {hashFile,safeFileId} from './stream-files.js';
import {schemas,Id,type EntityChange,type EntityKind,type WorkspaceState} from '../src/model-v2.js';
import {z} from 'zod';
import {ProjectStore} from './storage.js';
import {validateWorkspace} from './validate-workspace.js';

type PackageKind='full'|'course'|'git';
type PackageData={version:2;kind:PackageKind;projectId:string;revision:number;courseId?:string;entities:EntityChange[];documents:{id:string;kind:DocumentRecord['kind'];ownerId:string;hash:string;revision:number;generation:number}[];assets:Record<string,{hash:string;size:number}>;externalRelations:unknown[]};
type Difference={key:string;category:'field'|'document';kind:EntityKind|'documents';id:string;field?:string;local:unknown;incoming:unknown;affectedCourses:string[]};
type Preview={id:string;hash:string;revision:number;epoch:number;projectId:string;kind:PackageKind;courseId?:string;differences:Difference[];newEntities:number;missingAssets:string[];alreadyApplied:boolean};
const PackageSchema=z.object({version:z.literal(2),kind:z.enum(['full','course','git']),projectId:Id,revision:z.number().int().nonnegative(),courseId:Id.optional(),entities:z.array(z.object({kind:z.string(),id:Id,value:z.record(z.unknown())})),documents:z.array(z.object({id:Id,kind:z.enum(['knowledge','board','course-note']),ownerId:Id,hash:z.string().regex(/^[a-f0-9]{64}$/),generation:z.number().int().positive(),revision:z.number().int().nonnegative()})),assets:z.record(Id,z.object({hash:z.string().regex(/^[a-f0-9]{64}$/),size:z.number().int().nonnegative().max(500_000_000)})),externalRelations:z.array(z.unknown()).default([])});
const digest=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
const entitiesOf=(p:WorkspaceState):EntityChange[]=>Object.entries(p).filter(([k])=>k in schemas||k==='suggestions'||k==='batches').flatMap(([kind,items])=>Object.entries(items as Record<string,unknown>).map(([id,value])=>({kind:kind as EntityKind,id,value})));
const plain=(b:Uint8Array)=>{const d=new Y.Doc();try{Y.applyUpdate(d,b);return [...d.getMap<any>('blocks').values()].map(v=>v instanceof Y.Map?String(v.get('prop:text')??v.get('prop:latex')??''):'').filter(Boolean).join('\n\n');}finally{d.destroy();}};
const comparison=(bytes:Uint8Array)=>{const doc=new Y.Doc();try{Y.applyUpdate(doc,bytes);const blocks=[...doc.getMap<Y.Map<any>>('blocks').values()].filter(b=>b instanceof Y.Map),images=blocks.filter(b=>b.get('sys:flavour')==='affine:image'),files=blocks.filter(b=>b.get('sys:flavour')==='affine:attachment'),elements=blocks.map(nativeElements).filter(Boolean),positions=blocks.filter(b=>b.get('prop:xywh')).map(b=>String(b.get('prop:xywh')));return `${plain(bytes).slice(0,30000)}\n\n—— 完整原生版本 ——\n内容块 ${blocks.length}；图片 ${images.length}；附件 ${files.length}；画布元素 ${elements.reduce((n,e)=>n+e!.size,0)}\n${files.map(b=>`附件：${b.get('prop:name')??b.get('prop:sourceId')}`).join('\n')}\n${positions.length?`卡片位置（前30项，共${positions.length}项）：\n${positions.slice(0,30).join('\n')}`:''}\n内容校验：${digest(bytes)}`;}finally{doc.destroy();}};
export class PackagesV2 {
 private prepared=new Map<string,{directory:string;data:PackageData;preview:Preview;files:Record<string,{hash:string;size:number}>}>();
 constructor(readonly store:WorkspaceStore){store.native.db.exec('CREATE TABLE IF NOT EXISTS applied_packages(hash TEXT PRIMARY KEY,revision INTEGER NOT NULL)');}
 async export(kind:PackageKind,courseId?:string,options:{signal?:AbortSignal;progress?:(bytes:number)=>void;phase?:(name:string,done:number,total:number)=>void}={}) {
  options.signal?.throwIfAborted();options.phase?.('创建一致快照',0,1);const directory=await mkdtemp(path.join(this.store.directory,'history','export-'));const snapshotDirectory=path.join(directory,'snapshot');await mkdir(snapshotDirectory);
  await this.store.serial(()=>this.store.native.snapshot(path.join(snapshotDirectory,'workspace.sqlite')));
  const snapshot=await WorkspaceStore.open(snapshotDirectory);let completed=false;
  try{
   options.signal?.throwIfAborted();
   const p=snapshot.state();if(kind==='course'&&(!courseId||!p.courses[courseId]||p.courses[courseId].deletedAt))throw new DomainError('请选择可用课程。');
   const all=entitiesOf(p);let entities=all;const nodeIds=new Set<string>(),docIds=new Set<string>(),assetIds=new Set<string>();let externalRelations:unknown[]=[];
   if(kind==='course'){
    const members=Object.values(p.members).filter(m=>m.courseId===courseId);members.forEach(m=>nodeIds.add(m.nodeId));
    entities=all.filter(c=>{const v=c.value as any;switch(c.kind){case 'courses':return c.id===courseId;case 'folders':case 'members':case 'boards':return v.courseId===courseId;case 'nodes':return nodeIds.has(c.id);case 'resources':return nodeIds.has(v.nodeId);case 'relations':return nodeIds.has(v.source)&&nodeIds.has(v.target);default:return false;}});
    externalRelations=Object.values(p.relations).filter(r=>nodeIds.has(r.source)!==nodeIds.has(r.target));
   }
   for(const e of entities){const v=e.value as any;if(e.kind==='nodes'||e.kind==='boards')docIds.add(v.docId);if(e.kind==='members'&&v.noteDocId)docIds.add(v.noteDocId);if(e.kind==='resources'&&v.kind==='attachment')assetIds.add(v.id);}
   if(kind!=='course')for(const row of snapshot.native.db.prepare('SELECT id FROM blob_catalog').all() as {id:string}[])assetIds.add(row.id);
   const documents:PackageData['documents']=[],entries:ArchiveEntry[]=[];await mkdir(path.join(directory,'docs'));
   let preparedDocs=0;for(const id of docIds){options.signal?.throwIfAborted();options.phase?.('准备原生文档',preparedDocs++,docIds.size);const d=snapshot.doc(id);if(!d)continue;const deps=nativeDependencies(d.bytes);deps.assets.forEach(a=>assetIds.add(safeFileId(a)));if(deps.documents.some(id=>!docIds.has(id)))throw new DomainError('原生文档含包外同步嵌入或文档依赖，暂不能完整恢复；请先移除该强依赖或使用完整备份。');
    documents.push({id:d.id,kind:d.kind,ownerId:d.ownerId,hash:d.hash,revision:d.revision,generation:d.generation});const filename=path.join(directory,'docs',safeFileId(id));await writeFile(filename,d.bytes);entries.push({name:`docs/${id}.bin`,filename});
    if(kind==='git'){const readable=path.join(directory,'docs',`${id}.md`);await writeFile(readable,`# ${id}\n\n${plain(d.bytes)}\n`);entries.push({name:`readable/${id}.md`,filename:readable});}
   }
   const assets:PackageData['assets']={};let preparedAssets=0;for(const id of assetIds){options.signal?.throwIfAborted();options.phase?.('校验附件',preparedAssets++,assetIds.size);const filename=path.join(this.store.directory,'assets',safeFileId(id));const info=await hashFile(filename,options.signal).catch(error=>{options.signal?.throwIfAborted();if(error.code!=='ENOENT')throw error;throw new DomainError(`附件缺失：${id}。请补齐后导出完整包。`);});assets[id]=info;if(kind!=='git')entries.push({name:`assets/${id}`,filename});}
   const data:PackageData={version:2,kind,projectId:p.id,revision:p.revision,courseId,entities,documents,assets,externalRelations};
   const filename=path.join(directory,'package.json');await writeFile(filename,JSON.stringify(data));entries.push({name:'package.json',filename});
   if(kind==='full')entries.push({name:'workspace.sqlite',filename:path.join(snapshotDirectory,'workspace.sqlite')});
   if(kind==='git'){
    await mkdir(path.join(directory,'history'));
    for(const event of snapshot.native.db.prepare('SELECT id,at,detail FROM events').iterate() as Iterable<any>){const filename=path.join(directory,'history',`event-${event.id}.json`);await writeFile(filename,JSON.stringify(event));entries.push({name:`history/event-${event.id}.json`,filename});}
    for(const record of snapshot.native.db.prepare('SELECT * FROM document_history').iterate() as Iterable<any>){const name=`doc-${safeFileId(record.id)}-${record.generation}-${record.revision}-${record.hash}.json`,filename=path.join(directory,'history',name);await writeFile(filename,JSON.stringify({...record,bytes:record.bytes.toString('base64')}));entries.push({name:`history/${name}`,filename});}
   }
   options.phase?.('校验归档输入',0,entries.length);const archive=path.join(directory,`${kind}.zip`);await writeArchive(archive,entries,{kind,projectId:p.id,revision:p.revision,courseId},{...options,onWrite:()=>options.phase?.('写入 ZIP',0,1)});completed=true;return {archive,directory,revision:p.revision};
  }finally{snapshot.close();if(!completed)await rm(directory,{recursive:true,force:true});}
 }
 async preview(archive:string,options:{signal?:AbortSignal}={}):Promise<Preview> {
  const directory=path.join(this.store.directory,'history',`import-${randomUUID()}`);let manifest;
  try{manifest=await readArchive(archive,directory,options);}catch(error){
   if(options.signal?.aborted||!(error instanceof DomainError)||!error.message.includes('格式或版本'))throw error;
   // Legacy ZIPs are validated by their original manifest/limits, migrated in isolation, then previewed normally.
   if((await stat(archive)).size>100_000_000)throw error;
   const legacyDirectory=await mkdtemp(path.join(this.store.directory,'history','legacy-'));let legacyWorkspace:WorkspaceStore|undefined;
   try{const legacy=new ProjectStore(legacyDirectory);await legacy.init();await legacy.restore(await readFile(archive),0);legacyWorkspace=await WorkspaceStore.open(legacyDirectory);const converted=await new PackagesV2(legacyWorkspace).export('full');return await this.preview(converted.archive,options);}finally{legacyWorkspace?.close();await rm(legacyDirectory,{recursive:true,force:true});}
  }
  try{
   const packageBytes=await readFile(path.join(directory,'package.json'));if(packageBytes.length>32*1024**2)throw new DomainError('交换元数据超限。');
   const data=PackageSchema.parse(JSON.parse(packageBytes.toString())) as PackageData;const p=this.store.state();
   if(data.version!==2||!['full','course','git'].includes(data.kind)||!Array.isArray(data.entities)||!Array.isArray(data.documents)||!data.assets)throw new DomainError('包格式或版本不兼容。');
   if((manifest.context as any)?.projectId!==data.projectId||(manifest.context as any)?.kind!==data.kind||(manifest.context as any)?.revision!==data.revision)throw new DomainError('清单与包身份不一致。');
   const seen=new Set<string>();let newEntities=0;const differences:Difference[]=[];
   const affected=(nodeId:string)=>Object.values(p.members).filter(m=>m.nodeId===nodeId&&!m.removedAt).map(m=>p.courses[m.courseId]?.title).filter(Boolean);
   for(const c of data.entities){options.signal?.throwIfAborted();safeFileId(c.id);const key=`${c.kind}:${c.id}`;if(seen.has(key))throw new DomainError('包内实体身份重复。');seen.add(key);if(!Object.hasOwn(schemas,c.kind)&&!['suggestions','batches'].includes(c.kind))throw new DomainError('包内实体类别不合法。');if(Object.hasOwn(schemas,c.kind))c.value=(schemas as any)[c.kind].parse(c.value);
    const incoming=c.value as any;if(incoming.id!==c.id&&c.kind in schemas)throw new DomainError('实体键与稳定身份不一致。');const local=(p as any)[c.kind]?.[c.id];if(!local){newEntities++;continue;}
    if(data.kind==='course'&&local.sourceProject!==incoming.sourceProject)throw new DomainError(`不同来源发生身份碰撞：${c.id}。不能自动合并。`);
    if(data.kind==='course'&&(local.docId&&incoming.docId!==local.docId||['members','boards','folders'].includes(c.kind)&&local.courseId!==incoming.courseId||c.kind==='members'&&(local.nodeId!==incoming.nodeId||local.noteDocId&&incoming.noteDocId&&local.noteDocId!==incoming.noteDocId)))throw new DomainError('同源实体的不可变身份或所属课程不一致，不能替换。');
    for(const field of Object.keys(incoming)){if(['id','docId','sourceProject','revision'].includes(field))continue;if(data.kind==='course'&&JSON.stringify(local[field])!==JSON.stringify(incoming[field]))differences.push({key:`${key}:${field}`,category:'field',kind:c.kind,id:c.id,field,local:local[field],incoming:incoming[field],affectedCourses:c.kind==='nodes'?affected(c.id):[]});}
   }
   const entityMap=new Map(data.entities.map(e=>[`${e.kind}:${e.id}`,e.value as any]));
   if(data.kind==='course'){
    const members=data.entities.filter(e=>e.kind==='members').map(e=>e.value as any),nodes=new Set(members.map(m=>m.nodeId));
    for(const c of data.entities){const v=c.value as any;if(c.kind==='courses'&&c.id!==data.courseId||['folders','members','boards'].includes(c.kind)&&v.courseId!==data.courseId||c.kind==='nodes'&&!nodes.has(c.id)||c.kind==='resources'&&!nodes.has(v.nodeId)||c.kind==='relations'&&(!nodes.has(v.source)||!nodes.has(v.target))||['suggestions','batches'].includes(c.kind))throw new DomainError('课程包包含其他课程或无关知识，未改变当前项目。');}
   }
   const docIds=new Set<string>();
   for(const d of data.documents){safeFileId(d.id);if(docIds.has(d.id))throw new DomainError('原生文档身份重复。');docIds.add(d.id);if(!manifest.files[`docs/${d.id}.bin`]||manifest.files[`docs/${d.id}.bin`].size>15_000_000)throw new DomainError('原生文档缺失或超出15MB边界。');const bytes=await readFile(path.join(directory,'docs',`${d.id}.bin`));if(digest(bytes)!==d.hash)throw new DomainError('原生文档哈希不符。');const native=new Y.Doc();try{Y.applyUpdate(native,bytes);}finally{native.destroy();}
    const kind=d.kind==='knowledge'?'nodes':d.kind==='board'?'boards':'members',owner=entityMap.get(`${kind}:${d.ownerId}`);if(!owner||(d.kind==='course-note'?owner.noteDocId:owner.docId)!==d.id)throw new DomainError('文档所有者或身份不符。');
    const existing=this.store.doc(d.id);if(existing&&(existing.kind!==d.kind||existing.ownerId!==d.ownerId))throw new DomainError('原生文档身份碰撞。');if(data.kind==='course'&&existing&&existing.hash!==d.hash)differences.push({key:`documents:${d.id}`,category:'document',kind:'documents',id:d.id,local:comparison(existing.bytes),incoming:comparison(bytes),affectedCourses:d.kind==='knowledge'?affected(d.ownerId):[]});
   }
   const missingAssets:string[]=[];for(const [id,info] of Object.entries(data.assets)){safeFileId(id);const packaged=manifest.files[`assets/${id}`];if(data.kind!=='git'&&(!packaged||packaged.hash!==info.hash||packaged.size!==info.size))throw new DomainError(`附件缺失或校验失败：${id}`);if(data.kind==='git'){try{const current=await hashFile(path.join(this.store.directory,'assets',id));if(current.hash!==info.hash)throw new DomainError('同名附件内容不同。');}catch(e:any){if(e.code==='ENOENT')missingAssets.push(id);else throw e;}}else{try{const current=await hashFile(path.join(this.store.directory,'assets',id));if(current.hash!==info.hash)throw new DomainError('同名附件内容不同，不能覆盖。');}catch(e:any){if(e.code!=='ENOENT')throw e;}}}
   // Dependency closure includes native images/attachments and the independent course note.
   for(const d of data.documents){const deps=nativeDependencies(await readFile(path.join(directory,'docs',`${d.id}.bin`)));if(deps.assets.some(id=>!data.assets[id])||deps.documents.some(id=>!docIds.has(id)))throw new DomainError('原生文档依赖不完整。');}
   for(const c of data.entities){const v=c.value as any;if(c.kind==='members'&&(!entityMap.has(`courses:${v.courseId}`)||!entityMap.has(`nodes:${v.nodeId}`)||v.folderId&&!entityMap.has(`folders:${v.folderId}`)))throw new DomainError('课程成员引用不完整。');if(c.kind==='boards'){if(!entityMap.has(`courses:${v.courseId}`)||v.refs.some((ref:any)=>!entityMap.has(`nodes:${ref.nodeId}`))||v.edges.some((edge:any)=>!entityMap.has(`relations:${edge.relationId}`)))throw new DomainError('地图引用不完整。');}if(c.kind==='relations'&&(!entityMap.has(`nodes:${v.source}`)||!entityMap.has(`nodes:${v.target}`)))throw new DomainError('关系端点不完整。');if(c.kind==='resources'&&(!entityMap.has(`nodes:${v.nodeId}`)||v.kind==='attachment'&&!data.assets[v.id]))throw new DomainError('资料引用不完整。');}
   if(data.kind==='course'&&!entityMap.has(`courses:${data.courseId}`))throw new DomainError('缺少课程身份。');
   const id=randomUUID(),hash=(await hashFile(archive)).hash;const preview:Preview={id,hash,revision:p.revision,epoch:p.epoch,projectId:p.id,kind:data.kind,courseId:data.courseId,differences,newEntities,missingAssets,alreadyApplied:data.kind==='course'&&!!this.store.native.db.prepare('SELECT hash FROM applied_packages WHERE hash=?').get(hash)};this.prepared.set(id,{directory,data,preview,files:manifest.files});return preview;
  }catch(error){await rm(directory,{recursive:true,force:true});throw error;}
 }
 async cancel(id:string){const prepared=this.prepared.get(id);if(!prepared)return;this.prepared.delete(id);await rm(prepared.directory,{recursive:true,force:true});}
 async fillAttachments(id:string,input:{hash:string;revision:number}){return this.store.serial(async()=>{
  const prepared=this.prepared.get(id);if(!prepared)throw new DomainError('预览已失效。');const {data,preview,directory}=prepared,p=this.store.state(),settings=this.store.get('settings','project');
  if(data.kind!=='full'||data.projectId!==p.id||input.hash!==preview.hash||input.revision!==p.revision||preview.revision!==p.revision)throw new DomainError('补齐包的来源或修订不匹配，请重新核对。',409);
  const missing:string[]=settings.missingAttachments??[],filled:string[]=[];
  const {storeStream}=await import('./stream-files.js');
  for(const asset of missing){const expected=this.store.native.db.prepare('SELECT hash,size FROM blob_catalog WHERE id=?').get(asset) as any,packaged=data.assets[asset];if(!packaged)continue;if(!expected||expected.hash!==packaged.hash||expected.size!==packaged.size)throw new DomainError('附件清单与当前项目不匹配。');await storeStream(path.join(this.store.directory,'assets'),asset,createReadStream(path.join(directory,'assets',asset)));filled.push(asset);}
  const remaining=missing.filter(id=>!filled.includes(id));this.store.native.commit({expectedRevision:p.revision,epoch:p.epoch,documents:[],entities:[{kind:'settings',id:'project',value:{...settings,missingAttachments:remaining}}]});
  this.prepared.delete(id);await rm(directory,{recursive:true,force:true});return {filled,missingAssets:remaining};
 });}
 async apply(id:string,input:{hash:string;revision:number;choices:Record<string,'local'|'incoming'>}) {return this.store.serial(async()=>{
  const prepared=this.prepared.get(id);if(!prepared)throw new DomainError('预览已失效，请重新上传。');const {data,preview,directory}=prepared,p=this.store.state();
  if(input.hash!==preview.hash||input.revision!==p.revision||preview.revision!==p.revision||preview.projectId!==p.id||preview.epoch!==p.epoch)throw new DomainError('目标项目或导入预览已过期，请重新比较。',409);
  if(data.kind==='course'&&this.store.native.db.prepare('SELECT hash FROM applied_packages WHERE hash=?').get(preview.hash)){this.prepared.delete(id);await rm(directory,{recursive:true,force:true});return {state:this.store.native.state(),missingAssets:preview.missingAssets,reused:true};}
  if(data.kind==='course')for(const d of preview.differences)if(!['local','incoming'].includes(input.choices[d.key]))throw new DomainError('请逐项选择本机或导入内容。');
  for(const [asset,info] of Object.entries(data.assets))if(data.kind!=='git'){
   const source=path.join(directory,'assets',asset),actual=await hashFile(source);if(actual.hash!==info.hash||actual.size!==info.size)throw new DomainError('暂存附件已变化。');
   const {storeStream}=await import('./stream-files.js');await storeStream(path.join(this.store.directory,'assets'),asset,createReadStream(source));
  }
  for(const [name,expected] of Object.entries(prepared.files))if(name==='workspace.sqlite'||name.startsWith('history/')){const actual=await hashFile(path.join(directory,name));if(actual.hash!==expected.hash||actual.size!==expected.size)throw new DomainError('暂存历史或数据库已变化，请重新校验。');}
  const documents:DocumentWrite[]=[],changes:EntityChange[]=[];
  const result=this.store.native.db.transaction(()=>{
   // Full recovery is an explicit replacement; course updates retain all entities absent from the package.
   if(data.kind!=='course'){
    this.store.native.db.prepare('INSERT INTO events(at,detail) VALUES (?,?)').run(new Date().toISOString(),JSON.stringify({beforeRestore:p}));
    this.store.native.db.exec('DELETE FROM entities; DELETE FROM search_text; DELETE FROM applied_packages;');
    this.store.native.db.prepare('INSERT INTO entities VALUES (?,?,?)').run('settings','project',JSON.stringify({id:data.projectId,schemaVersion:2,missingAttachments:preview.missingAssets}));
    this.store.native.db.exec("INSERT OR IGNORE INTO document_history SELECT id,generation,revision,bytes,hash,'full-restore' FROM documents");
    this.store.native.db.exec('DELETE FROM documents;');
   }
   for(const c of data.entities){let value=structuredClone(c.value) as any;const local=(p as any)[c.kind]?.[c.id];if(data.kind==='course'&&local){value={...local,...value};for(const diff of preview.differences.filter(d=>d.kind===c.kind&&d.id===c.id))if(input.choices[diff.key]==='local')value[diff.field!]=local[diff.field!];if(c.kind==='nodes'){const changed=['title','summary','type','deletedAt'].some(field=>JSON.stringify(value[field])!==JSON.stringify(local[field]))||preview.differences.some(d=>d.category==='document'&&d.id===local.docId&&input.choices[d.key]==='incoming');value.revision=local.revision+(changed?1:0);}}
    this.store.native.db.prepare('INSERT INTO entities VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET json=excluded.json').run(c.kind,c.id,JSON.stringify(value));changes.push({...c,value});
   }
   for(const d of data.documents){const currentOwner=this.store.get(d.kind==='knowledge'?'nodes':d.kind==='board'?'boards':'members',d.ownerId);if(data.kind==='course'&&(d.kind==='course-note'?currentOwner?.noteDocId:currentOwner?.docId)!==d.id)continue;const existing=this.store.doc(d.id);if(data.kind==='course'&&existing&&(existing.hash===d.hash||input.choices[`documents:${d.id}`]==='local'))continue;
    const bytes=readFileSync(path.join(directory,'docs',`${d.id}.bin`));if(digest(bytes)!==d.hash)throw new DomainError('暂存原生文档已变化，请重新比较。');
    if(existing)this.store.native.db.prepare('INSERT OR IGNORE INTO document_history VALUES (?,?,?,?,?,?)').run(existing.id,existing.generation,existing.revision,existing.bytes,existing.hash,'course-import');
    this.store.native.db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET generation=excluded.generation,revision=excluded.revision,bytes=excluded.bytes,hash=excluded.hash').run(d.id,d.kind,d.ownerId,(existing?.generation??d.generation)+1,(existing?.revision??d.revision)+1,bytes,d.hash);
    documents.push({id:d.id,kind:d.kind,ownerId:d.ownerId,generation:(existing?.generation??d.generation)+1,expectedRevision:0,bytes});
   }
   for(const [asset,info] of Object.entries(data.assets))this.store.native.db.prepare('INSERT OR IGNORE INTO blob_catalog VALUES (?,?,?)').run(asset,info.hash,info.size);
   // The user chooses the shared name separately from body content. Apply that name to
   // the selected snapshot without merging any discarded body/history into it.
   if(data.kind==='course')for(const c of changes)if(c.kind==='nodes'){
    if(!preview.differences.some(d=>d.kind==='nodes'&&d.id===c.id&&d.field==='title'))continue;const node=c.value as WorkspaceState['nodes'][string],current=this.store.doc(node.docId);if(!current)continue;const native=new Y.Doc();try{Y.applyUpdate(native,current.bytes);const root=[...native.getMap<Y.Map<any>>('blocks').values()].find(b=>b instanceof Y.Map&&b.get('sys:flavour')==='affine:page');if(!root||String(root.get('prop:title')??'')===node.title)continue;
     root.set('prop:title',new Y.Text(node.title));const bytes=Y.encodeStateAsUpdate(native),write=documents.find(d=>d.id===current.id);if(!write)this.store.native.db.prepare('INSERT OR IGNORE INTO document_history VALUES (?,?,?,?,?,?)').run(current.id,current.generation,current.revision,current.bytes,current.hash,'import-title-choice');
     this.store.native.db.prepare('UPDATE documents SET bytes=?,hash=?,generation=?,revision=? WHERE id=?').run(Buffer.from(bytes),digest(bytes),current.generation+(write?0:1),current.revision+(write?0:1),current.id);
     if(write)write.bytes=bytes;else documents.push({id:current.id,kind:current.kind,ownerId:current.ownerId,generation:current.generation+1,expectedRevision:0,bytes});
    }finally{native.destroy();}
   }
   validateWorkspace(this.store.state());
   // Metadata and the selected native map snapshot must describe the same cards/connectors.
   for(const c of changes)if(c.kind==='boards'){
    const b=c.value as WorkspaceState['boards'][string],d=this.store.doc(b.docId);
    if(!d){if(b.refs.length||b.edges.length)throw new DomainError('地图缺少原生内容，当前项目未改变。');continue;}
    const native=new Y.Doc();try{Y.applyUpdate(native,d.bytes);const blocks=native.getMap<Y.Map<any>>('blocks');const elements=[...blocks.values()].filter(v=>v instanceof Y.Map).map(v=>nativeElements(v));
     if(b.refs.some(r=>!blocks.has(r.blockId))||b.edges.some(e=>!elements.some(v=>v instanceof Y.Map&&v.has(e.elementId))))throw new DomainError('地图卡片或连线与所选原生版本不匹配，请为地图内容和映射选择一致的版本。当前项目未改变。');
    }finally{native.destroy();}
   }
   this.store.reindexChanges(changes,documents);
   this.store.native.db.prepare('UPDATE state SET revision=revision+1,epoch=epoch+1 WHERE id=1').run();
   this.store.native.db.prepare('INSERT INTO commits VALUES (?,?,?)').run(p.revision+1,new Date().toISOString(),JSON.stringify({import:preview.hash,kind:data.kind}));
   this.store.native.db.prepare('INSERT INTO events(at,detail) VALUES (?,?)').run(new Date().toISOString(),JSON.stringify({import:preview.hash,kind:data.kind,missingAttachments:preview.missingAssets}));
   if(data.kind==='course')this.store.native.db.prepare('INSERT OR IGNORE INTO applied_packages VALUES (?,?)').run(preview.hash,p.revision+1);
   if(data.kind==='full'){
    // The consistent SQLite snapshot also carries review/audit and discarded document versions.
    const restored=new DocumentStore(path.join(directory,'workspace.sqlite'));
    try{
     if(restored.db.pragma('quick_check',{simple:true})!=='ok')throw new DomainError('备份数据库完整性校验失败。');
     for(const history of restored.db.prepare('SELECT * FROM document_history').iterate() as Iterable<any>){if(digest(history.bytes)!==history.hash)throw new DomainError('原生历史内容校验失败。');this.store.native.db.prepare('INSERT OR IGNORE INTO document_history VALUES (?,?,?,?,?,?)').run(history.id,history.generation,history.revision,history.bytes,history.hash,history.reason);}
     for(const event of restored.db.prepare('SELECT at,detail FROM events').iterate() as Iterable<any>)this.store.native.db.prepare('INSERT INTO events(at,detail) VALUES (?,?)').run(event.at,event.detail);
    }finally{restored.close();}
   }
   if(data.kind==='git')for(const name of readdirSync(path.join(directory,'history'))){const record=JSON.parse(readFileSync(path.join(directory,'history',name),'utf8'));if(name.startsWith('event-'))this.store.native.db.prepare('INSERT INTO events(at,detail) VALUES (?,?)').run(record.at,record.detail);else {const bytes=Buffer.from(record.bytes,'base64');if(digest(bytes)!==record.hash)throw new DomainError('版本历史哈希不符。');this.store.native.db.prepare('INSERT OR IGNORE INTO document_history VALUES (?,?,?,?,?,?)').run(record.id,record.generation,record.revision,bytes,record.hash,record.reason);}}
   return {state:this.store.native.state(),missingAssets:preview.missingAssets};
  });
  const output=result.immediate();this.prepared.delete(id);await rm(directory,{recursive:true,force:true});return output;
 });}
}
