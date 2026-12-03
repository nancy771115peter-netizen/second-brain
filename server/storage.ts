import { mkdir, readFile, readdir, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import writeFileAtomic from 'write-file-atomic';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import * as Y from 'yjs';
import { z } from 'zod';
import { ProjectSchema, type Project, type Mutation } from '../src/shared.js';
import { applyActions, DomainError, initialProject } from './domain.js';
const MAX_ARCHIVE=100_000_000,MAX_UNPACKED=150_000_000,MAX_ENTRIES=5000;
const hash=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
const safeId=(id:string)=>{if(!/^[a-zA-Z0-9_-]{1,200}$/.test(id))throw new DomainError('文件标识不合法。');return id;};
function readableBody(encoded?:string):string{
  if(!encoded)return '';
  const d=new Y.Doc();Y.applyUpdate(d,Buffer.from(encoded,'base64'));const blocks=d.getMap<any>('blocks').toJSON() as Record<string,any>;
  const visited=new Set<string>();const render=(id:string):string=>{if(visited.has(id))return '';visited.add(id);const b=blocks[id];if(!b)return '';const f=b['sys:flavour'],text=String(b['prop:text']??'');let own='';if(f==='affine:paragraph'){const t=b['prop:type'];own=/^h[1-6]$/.test(t)?`${'#'.repeat(Number(t[1]))} ${text}`:text;}else if(f==='affine:list')own=`- ${text}`;else if(f==='affine:latex')own=`$$\n${b['prop:latex']??''}\n$$`;else if(f==='affine:code')own=`\`\`\`${b['prop:language']??''}\n${text}\n\`\`\``;else if(text)own=text;return [own,...(b['sys:children']??[]).map(render)].filter(Boolean).join('\n\n');};
  const root=Object.keys(blocks).find(id=>blocks[id]['sys:flavour']==='affine:page');const body=root?render(root):Object.keys(blocks).map(render).join('\n\n');d.destroy();return body;
}
export class ProjectStore {
  private tail:Promise<unknown>=Promise.resolve();
  private blobTail:Promise<unknown>=Promise.resolve();
  constructor(public directory:string){}
  async init(){await mkdir(this.directory,{recursive:true});await mkdir(path.join(this.directory,'assets'),{recursive:true});await mkdir(path.join(this.directory,'history'),{recursive:true});try{await this.read();}catch(e:any){if(e.code!=='ENOENT')throw e;await this.write(initialProject());}}
  async read():Promise<Project>{return ProjectSchema.parse(JSON.parse(await readFile(path.join(this.directory,'project.json'),'utf8'))) as Project;}
  async write(p:Project){await writeFileAtomic(path.join(this.directory,'project.json'),JSON.stringify(p,null,2)+'\n',{fsync:true});}
  serial<T>(fn:()=>Promise<T>):Promise<T>{const work=this.tail.then(fn);this.tail=work.catch(()=>{});return work;}
  async mutate(input:Mutation){return this.serial(async()=>{
    const old=await this.read();if(old.revision!==input.expectedRevision)throw new DomainError('内容已被其他窗口更新。当前修改仍保留，请先处理冲突。',409,'REVISION_CONFLICT');
    let p=applyActions(old,input.actions);
    const allowed=new Set(['__collection',...Object.values(p.nodes).map(n=>n.docId),...Object.values(p.boards).map(b=>b.docId)]);
    for(const [id,value] of Object.entries(input.docs??{})){
      if(!allowed.has(id)||typeof value!=='string'||value.length>15_000_000)throw new DomainError('文档不存在或超出大小限制。');
      const data=Buffer.from(value,'base64');const native=new Y.Doc();try{Y.applyUpdate(native,data);}catch{throw new DomainError('原生文档数据不合法。');}finally{native.destroy();}
      if(p.docs[id]!==value){p.docs[id]=value;const n=Object.values(p.nodes).find(n=>n.docId===id);if(n)n.revision++;}
    }
    p.revision=old.revision+1;p.updatedAt=new Date().toISOString();
    if(input.actions.length)await writeFileAtomic(path.join(this.directory,'history',`${old.revision}.json`),JSON.stringify(old),{fsync:true});
    await this.write(p);return p;
  });}
  async putBlob(id:string,bytes:Uint8Array){safeId(id);const work=this.blobTail.then(async()=>{try{const existing=await this.getBlob(id);if(hash(existing)!==hash(bytes))throw new DomainError('附件身份已存在且内容不同，未覆盖原附件。',409);return {hash:hash(bytes),size:bytes.length};}catch(e:any){if(e.code!=='ENOENT')throw e;}await writeFileAtomic(path.join(this.directory,'assets',id),Buffer.from(bytes),{fsync:true});return {hash:hash(bytes),size:bytes.length};});this.blobTail=work.catch(()=>{});return work;}
  async getBlob(id:string){return readFile(path.join(this.directory,'assets',safeId(id)));}
  async blobIds(){return readdir(path.join(this.directory,'assets'));}
  async backup(){return this.serial(async()=>{
    const p=await this.read();const files:Record<string,Uint8Array>={'project.json':strToU8(JSON.stringify(p,null,2))};
    const assetIds=await this.blobIds();if(assetIds.length+Object.keys(p.nodes).length+3>MAX_ENTRIES)throw new DomainError('数据超过 ZIP 备份上限，请先停止服务，再复制整个数据目录备份。');
    let rawSize=files['project.json'].length;for(const id of assetIds){rawSize+=(await stat(path.join(this.directory,'assets',safeId(id)))).size;if(rawSize>MAX_UNPACKED)throw new DomainError('数据超过 ZIP 备份上限，请先停止服务，再复制整个数据目录备份。');}
    for(const id of assetIds)files[`assets/${safeId(id)}`]=await this.getBlob(id);
    for(const n of Object.values(p.nodes))files[`readable/${safeId(n.id)}.md`]=strToU8(`# ${n.title}\n\n${n.summary}\n\n${readableBody(p.docs[n.docId])}\n\n---\n知识 ID：${n.id}\n原生正文：${n.docId}\n${n.deletedAt?'状态：回收站\n':''}正文与画布的完整可恢复状态保存在 project.json 的 docs 字段。\n`);
    files['readable/relations.json']=strToU8(JSON.stringify(p.relations,null,2));
    files['manifest.json']=strToU8(JSON.stringify({format:'course-second-brain',schemaVersion:1,projectId:p.id,revision:p.revision,files:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,hash(v)]))},null,2));
    if(Object.keys(files).length>MAX_ENTRIES||Object.values(files).reduce((size,data)=>size+data.length,0)>MAX_UNPACKED)throw new DomainError('数据超过 ZIP 备份上限，请先停止服务，再复制整个数据目录备份。');
    const archive=zipSync(files,{level:6});if(archive.length>MAX_ARCHIVE)throw new DomainError('完整 ZIP 超过 100 MB，请先停止服务，再复制整个数据目录备份。');return archive;
  });}
  async restore(bytes:Uint8Array,expectedRevision:number){return this.serial(async()=>{
    if(bytes.length>MAX_ARCHIVE)throw new DomainError('备份超过 100 MB，未修改当前项目。');
    let total=0,count=0;let files:Record<string,Uint8Array>;try{files=unzipSync(bytes,{filter:f=>{total+=f.originalSize;count++;if(total>MAX_UNPACKED||count>MAX_ENTRIES)throw new DomainError('备份展开后超出大小或条目限制。');if(f.name.includes('..')||f.name.startsWith('/')||f.name.includes('\\'))throw new DomainError('备份包含不合法路径。');return true;}});}catch(e){if(e instanceof DomainError)throw e;throw new DomainError('无法读取备份 ZIP。');}
    if(!files['manifest.json']||!files['project.json'])throw new DomainError('缺少备份清单或项目数据。');
    const rawManifest=JSON.parse(strFromU8(files['manifest.json']));if(rawManifest?.format!=='course-second-brain'||rawManifest?.schemaVersion!==1)throw new DomainError('备份格式或版本不兼容，当前项目未改变。');
    const manifest=z.object({format:z.literal('course-second-brain'),schemaVersion:z.literal(1),projectId:z.string(),revision:z.number(),files:z.record(z.string())}).parse(rawManifest);
    if(!manifest.files['project.json']||Object.keys(files).some(name=>name!=='manifest.json'&&!manifest.files[name]))throw new DomainError('备份清单未完整覆盖数据。');
    for(const [name,digest] of Object.entries(manifest.files)){if(!files[name]||hash(files[name])!==digest)throw new DomainError(`备份校验失败：${name}。当前项目未改变。`);}
    const p=ProjectSchema.parse(JSON.parse(strFromU8(files['project.json']))) as Project;
    if(p.id!==manifest.projectId||p.revision!==manifest.revision)throw new DomainError('备份清单与项目身份不一致。');
    for(const records of [p.nodes,p.boards,p.relations,p.resources])for(const [key,item] of Object.entries(records))if(key!==item.id)throw new DomainError('备份实体身份不一致。');
    const docIds=[...Object.values(p.nodes),...Object.values(p.boards)].map(item=>item.docId);if(new Set(docIds).size!==docIds.length)throw new DomainError('备份原生文档身份重复。');
    if(p.docs.__collection)for(const item of [...Object.values(p.nodes),...Object.values(p.boards)])if(!p.docs[item.docId])throw new DomainError('备份缺少原生文档。');
    for(const b of Object.values(p.boards)){if(!p.docs[b.docId]&&b.refs.length)throw new DomainError('备份缺少画布文档。');for(const r of b.refs)if(!p.nodes[r.nodeId])throw new DomainError('备份包含无效知识引用。');for(const e of b.edges)if(!p.relations[e.relationId])throw new DomainError('备份包含无效关系映射。');}
    for(const r of Object.values(p.relations))if(!p.nodes[r.source]||!p.nodes[r.target])throw new DomainError('备份关系端点缺失。');
    for(const r of Object.values(p.resources))if(!p.nodes[r.nodeId])throw new DomainError('备份资料所属知识缺失。');
    for(const r of Object.values(p.resources))if(r.kind==='attachment'&&(!files[`assets/${r.id}`]||hash(files[`assets/${r.id}`])!==r.hash))throw new DomainError(`附件缺失或校验失败：${r.name}`);
    for(const value of Object.values(p.docs)){const d=new Y.Doc();try{Y.applyUpdate(d,Buffer.from(value,'base64'));}catch{throw new DomainError('备份中的原生文档损坏。');}finally{d.destroy();}}
    for(const [name,data] of Object.entries(files))if(name.startsWith('assets/')){safeId(name.slice(7));try{const existing=await this.getBlob(name.slice(7));if(hash(existing)!==hash(data))throw new DomainError('备份附件与当前磁盘中的同名附件不一致，未改变当前项目。');}catch(e:any){if(e.code!=='ENOENT')throw e;}}
    const old=await this.read();if(old.revision!==expectedRevision)throw new DomainError('恢复前项目已更新，请重新确认。',409);
    await writeFileAtomic(path.join(this.directory,'history',`before-restore-${Date.now()}.json`),JSON.stringify(old),{fsync:true});
    for(const [name,data] of Object.entries(files))if(name.startsWith('assets/'))await this.putBlob(name.slice(7),data);
    p.revision=old.revision+1;p.updatedAt=new Date().toISOString();p.audit.push({at:p.updatedAt,action:'恢复备份',detail:`来源修订 ${manifest.revision}`});await this.write(p);return p;
  });}
}
