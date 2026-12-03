import { DocCollection, Schema, Text, Job, type Doc } from '@blocksuite/store';
import { AffineSchemas, createDefaultDoc, type SurfaceBlockModel } from '@blocksuite/blocks';
import { effects } from '@blocksuite/presets/effects';
import { effects as blockEffects } from '@blocksuite/blocks/effects';
import * as Y from 'yjs';
import { rebaseActions } from './conflicts';
import { NoteDisplayMode } from '@blocksuite/affine-model';
import type { Action, Board, Knowledge, Project, Relation } from './shared';
import { nodeLabels, relationLabels } from './shared';
import '@toeverything/theme/style.css';
import 'katex/dist/katex.min.css';
blockEffects();effects();
export function toBase64(data:Uint8Array){let s='';for(let i=0;i<data.length;i+=8192)s+=String.fromCharCode(...data.subarray(i,i+8192));return btoa(s);}
export function fromBase64(s:string){return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
export class ApiError extends Error {constructor(message:string,public status:number,public code?:string){super(message);}}
export async function request<T>(url:string,options:RequestInit={}):Promise<T>{let r:Response;try{r=await fetch(url,options);}catch{throw new Error('无法连接本机服务。请保持页面打开，重启服务后重试保存，或先下载草稿。');}if(!r.ok){const e=await r.json().catch(()=>({error:`请求失败 ${r.status}`}));throw new ApiError(e.error??'请求失败',r.status,e.code);}return r.json();}
export class Runtime extends EventTarget {
  collection:DocCollection;
  viewports=new Map<string,any>();
  status:'saved'|'saving'|'error'='saved'; error=''; directory='';
  dirty=new Set<string>(); pending:Action[]=[]; rejected:Action[]=[]; timer?:ReturnType<typeof setTimeout>; private saving=false; private suppressed=false; private preparing=0;
  constructor(public project:Project){
    super();
    this.collection=new DocCollection({id:project.id,schema:new Schema().register(AffineSchemas),blobSources:{main:{name:'disk',readonly:false,get:async key=>{const r=await fetch(`/api/blobs/${encodeURIComponent(key)}`);return r.ok?r.blob():null;},set:async(key,blob)=>{const r=await fetch(`/api/blobs/${encodeURIComponent(key)}`,{method:'PUT',body:blob});if(!r.ok)throw new Error('附件未能写入磁盘');return key;},delete:async()=>{},list:()=>request<string[]>('/api/blobs')}}});
    if(project.docs.__collection)Y.applyUpdate(this.collection.doc,fromBase64(project.docs.__collection));else this.collection.meta.initialize();
    for(const n of Object.values(project.nodes))this.ensureDoc(n.docId,n.title,n.summary);
    for(const b of Object.values(project.boards))this.ensureDoc(b.docId,b.title,'',true);
    this.collection.doc.on('update',()=>this.changed('__collection'));
    this.collection.start();
    request<{directory:string}>('/api/info').then(i=>{this.directory=i.directory;this.emit();});
  }
  emit(){this.dispatchEvent(new Event('change'));}
  doc(id:string){const d=this.collection.getDoc(id);if(!d)throw new Error('找不到文档');return d;}
  ensureDoc(id:string,title:string,summary='',board=false):Doc{
    let doc=this.collection.getDoc(id);
    if(!doc)doc=this.collection.createDoc({id});
    const saved=this.project.docs[id];if(saved)Y.applyUpdate(doc.spaceDoc,fromBase64(saved));
    doc.load();
    if(!doc.root){
      const root=doc.addBlock('affine:page',{title:new Text(title)});doc.addBlock('affine:surface',{},root);
      if(!board){const note=doc.addBlock('affine:note',{},root);doc.addBlock('affine:paragraph',{text:new Text(summary)},note);doc.addBlock('affine:paragraph',{text:new Text('我的理解与推导'),type:'h2'},note);doc.addBlock('affine:paragraph',{text:new Text('在这里记录定义、证明或例题。输入 / 可插入内容块。')},note);if(id==='knowledge-kernel')doc.addBlock('affine:latex',{latex:'\\ker T=\\{v\\in V\\mid T(v)=0\\}'},note);}
      this.dirty.add(id);this.dirty.add('__collection');
    }
    doc.resetHistory();doc.spaceDoc.on('update',()=>this.changed(id));return doc;
  }
  changed(id:string){if(this.suppressed)return;this.dirty.add(id);this.status='saving';this.emit();clearTimeout(this.timer);if(this.preparing)return;this.timer=setTimeout(()=>{void this.flush().catch(()=>{});},650);}
  snapshot(){const docs:Record<string,string>={};for(const id of this.dirty)docs[id]=toBase64(Y.encodeStateAsUpdate(id==='__collection'?this.collection.doc:this.doc(id).spaceDoc));return docs;}
  async flush():Promise<void>{
    clearTimeout(this.timer);while(this.preparing)await new Promise(r=>setTimeout(r,20));if(this.saving){while(this.saving)await new Promise(r=>setTimeout(r,20));if(this.status==='error')throw new Error(this.error);return this.flush();}
    if(!this.dirty.size&&!this.pending.length){this.status='saved';this.error='';this.emit();return;}
    this.saving=true;this.status='saving';this.emit();const docs=this.snapshot(),actions=this.pending.splice(0),keys=[...this.dirty];this.dirty.clear();
    const renamed:string[]=[],generated=new Set<Action>();
    try{
      for(const n of Object.values(this.project.nodes)){if(!keys.includes(n.docId)||n.deletedAt)continue;const title=(this.doc(n.docId).root as any)?.title?.toString();const proposed=actions.filter(a=>a.kind==='node.upsert'&&(a.node as any)?.id===n.id).at(-1)?.node as Knowledge|undefined;if(title!==undefined&&title!==(proposed??n).title){const action={kind:'node.upsert',node:{...n,...proposed,title}};actions.push(action);generated.add(action);renamed.push(n.id);}}
      this.project=await request<Project>('/api/mutate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expectedRevision:this.project.revision,actions,docs})});if(actions.some(a=>a.kind==='node.upsert'))this.syncCardSummaries();this.status=this.dirty.size||this.pending.length?'saving':'saved';this.error='';}
    catch(e){keys.forEach(k=>this.dirty.add(k));if(e instanceof ApiError&&e.status>=400&&e.status<500&&e.code!=='REVISION_CONFLICT'){this.rejected.push(...actions);}else this.pending.unshift(...actions.filter(a=>!generated.has(a)));this.status='error';this.error=(e as Error).message;throw e;}
    finally{this.saving=false;this.emit();}
    if(this.dirty.size||this.pending.length)return this.flush();
  }
  async commit(actions:Action[]){this.pending.push(...actions);return this.flush();}
  async retry(){this.status='saving';return this.flush();}
  async rebase(expectedRemoteRevision?:number){
    const latest=await request<Project>('/api/project');
    if(expectedRemoteRevision!==undefined&&latest.revision!==expectedRemoteRevision)throw new Error('磁盘内容在查看差异后又有变化，请重新处理冲突。');
    const rebased=rebaseActions(this.project,latest,this.pending);
    if(latest.id!==this.project.id)throw new Error('项目已由其他窗口恢复，请先下载当前草稿，然后重新载入。');
    this.suppressed=true;
    try{
      if(latest.docs.__collection)Y.applyUpdate(this.collection.doc,fromBase64(latest.docs.__collection));
      this.project=latest;
      for(const item of [...Object.values(latest.nodes),...Object.values(latest.boards)]){
        const existing=this.collection.getDoc(item.docId);
        if(existing){if(latest.docs[item.docId])Y.applyUpdate(existing.spaceDoc,fromBase64(latest.docs[item.docId]));}
        else this.ensureDoc(item.docId,item.title,'summary' in item?item.summary:'',!('summary' in item));
      }
    }finally{this.suppressed=false;}
    this.pending=rebased;
    for(const a of rebased)if(a.kind==='node.upsert'){const n=a.node as Knowledge,d=this.collection.getDoc(latest.nodes[n.id]?.docId??`knowledge-${n.id}`);if(d?.root)d.updateBlock(d.root,{title:new Text(n.title)});}
    this.emit();return this.retry();
  }
  fit(boardId:string){const g=this.viewports.get(boardId);if(g)g.viewport.setViewportByBound(g.elementsBound,[65,50,120,50],false);}
  focus(boardId:string,nodeId:string){const b=this.project.boards[boardId],ref=b.refs.find(r=>r.nodeId===nodeId),g=this.viewports.get(boardId);const m=ref?this.doc(b.docId).getBlockById(ref.blockId):null;if(g&&m){const [x,y,w,h]=JSON.parse((m as any).xywh);g.viewport.setViewport(0.95,[x+w/2,y+h/2]);g.selection.set({elements:[m.id]});}}
  draft(){return {project:this.project,docs:this.snapshot(),pending:this.pending,rejected:this.rejected};}
  getSurface(boardId:string){return this.doc(this.project.boards[boardId].docId).getBlocksByFlavour('affine:surface')[0]?.model as SurfaceBlockModel;}
  card(boardId:string,node:Knowledge,position?:[number,number]){
    const b=this.project.boards[boardId],doc=this.doc(b.docId);const count=b.refs.length;const [x,y]=position??[80+(count%3)*390,90+Math.floor(count/3)*260];
    const blockId=doc.addBlock('affine:note',{xywh:`[${x},${y},310,180]`,background:'--affine-palette-blue'},doc.root!.id);
    doc.addBlock('affine:paragraph',{text:new Text(`${nodeLabels[node.type]} · ${node.title}`),type:'h3'},blockId);
    doc.addBlock('affine:paragraph',{text:new Text(node.summary)},blockId);
    return {blockId,nodeId:node.id};
  }
  async addReference(boardId:string,nodeId:string,position?:[number,number]){
    const b=this.project.boards[boardId],n=this.project.nodes[nodeId];if(b.refs.some(r=>r.nodeId===nodeId&&this.doc(b.docId).hasBlock(r.blockId)))return;
    const ref=this.card(boardId,n,position);await this.commit([{kind:'board.references',boardId,refs:[...b.refs.filter(r=>this.doc(b.docId).hasBlock(r.blockId)),ref]}]);
  }
  async convertNote(boardId:string,blockId:string){
    await this.flush();
    const board=this.project.boards[boardId],source=this.doc(board.docId),note=source.getBlockById(blockId);
    if(!note||note.flavour!=='affine:note'||board.refs.some(r=>r.blockId===blockId))throw new Error('请先选中一个普通便签。');
    const job=new Job({collection:this.collection}),snapshot=job.blockToSnapshot(note);
    if(!snapshot||!snapshot.children.length)throw new Error('便签没有可转换的内容。');
    const lines=note.children.map(b=>(b as any).text?.toString?.()??(b as any).latex??'').filter(Boolean);
    const id=crypto.randomUUID(),node={id,title:(lines[0]||'便签知识点').slice(0,150),type:'concept' as const,summary:lines.join('\n').slice(0,3000)};
    this.preparing++;
    try{
      const target=this.ensureDoc(`knowledge-${id}`,node.title,node.summary);
      snapshot.props={...snapshot.props,hidden:false,displayMode:NoteDisplayMode.DocAndEdgeless};
      const imported=await job.snapshotToBlock(snapshot,target,target.root!.id);
      if(!imported)throw new Error('原生内容复制失败，原便签仍保留。');
      for(const existing of [...target.root!.children])if(existing.flavour==='affine:note'&&existing.id!==imported.id)target.deleteBlock(existing,{deleteChildren:true});
      this.pending.push({kind:'node.upsert',node},{kind:'board.references',boardId,refs:[...board.refs,{blockId,nodeId:id}]});
    }catch(e){this.collection.removeDoc(`knowledge-${id}`);this.dirty.delete(`knowledge-${id}`);throw e;}finally{this.preparing--;if(!this.pending.some(a=>a.kind==='node.upsert'&&(a.node as any)?.id===id))this.changed('__collection');}
    await this.flush();return id;
  }
  async removeReference(boardId:string,blockId:string){const b=this.project.boards[boardId],d=this.doc(b.docId),model=d.getBlockById(blockId);if(model)d.deleteBlock(model,{deleteChildren:true});await this.commit([{kind:'board.references',boardId,refs:b.refs.filter(r=>r.blockId!==blockId),edges:b.edges}]);}
  async updateNode(node:Pick<Knowledge,'id'|'title'|'type'|'summary'>){
    const existing=this.project.nodes[node.id];if(!existing)this.ensureDoc(`knowledge-${node.id}`,node.title,node.summary);
    else {const d=this.doc(existing.docId);if(d.root)d.updateBlock(d.root,{title:new Text(node.title)});}
    for(const b of Object.values(this.project.boards)){for(const ref of b.refs.filter(r=>r.nodeId===node.id)){const d=this.doc(b.docId),card=d.getBlockById(ref.blockId);if(card?.children[0])d.updateBlock(card.children[0],{text:new Text(`${nodeLabels[node.type]} · ${node.title}`)});if(card?.children[1])d.updateBlock(card.children[1],{text:new Text(node.summary)});}}
    await this.commit([{kind:'node.upsert',node}]);
  }
  syncCardSummaries(){for(const b of Object.values(this.project.boards))for(const r of b.refs){const n=this.project.nodes[r.nodeId];if(!n)continue;const d=this.doc(b.docId),m=d.getBlockById(r.blockId);const title=`${n.deletedAt?'已删除 · ':''}${nodeLabels[n.type]} · ${n.title}`;if(m?.children[0]&&(m.children[0] as any).text?.toString()!==title)d.updateBlock(m.children[0],{text:new Text(title)});if(m?.children[1]&&(m.children[1] as any).text?.toString()!==n.summary)d.updateBlock(m.children[1],{text:new Text(n.summary)});}}
  async deleteRelation(id:string){for(const board of Object.values(this.project.boards))for(const edge of board.edges.filter(e=>e.relationId===id)){const surface=this.getSurface(board.id);if(surface?.hasElementById(edge.elementId))surface.deleteElement(edge.elementId);}await this.commit([{kind:'relation.delete',id}]);}
  async drawRelation(boardId:string,relation:Relation){
    const b=this.project.boards[boardId],src=b.refs.find(r=>r.nodeId===relation.source),dst=b.refs.find(r=>r.nodeId===relation.target);if(!src||!dst)return;
    const surface=this.getSurface(boardId);const existing=b.edges.find(e=>e.relationId===relation.id);
    const props={source:{id:src.blockId},target:{id:dst.blockId},stroke:'#668394',strokeWidth:2,mode:2,text:new Text(relationLabels[relation.type]),frontEndpointStyle:'None',rearEndpointStyle:['comparison','error_association'].includes(relation.type)?'None':'Arrow'};
    if(existing&&surface.hasElementById(existing.elementId)){surface.updateElement(existing.elementId,props);return this.flush();}
    const elementId=surface.addElement({type:'connector',...props});await this.commit([{kind:'board.references',boardId,refs:b.refs,edges:[...b.edges.filter(e=>e.relationId!==relation.id),{elementId,relationId:relation.id}]}]);
  }
  async seed(){
    const chapter=this.project.boards.chapter;if(!chapter||chapter.refs.length||this.project.docs[chapter.docId])return this.flush();
    const positions:Record<string,[number,number]>={'linear-map':[60,60],subspace:[60,340],kernel:[500,60],image:[500,340],'rank-nullity':[940,190]};
    const refs=Object.values(this.project.nodes).map(n=>this.card('chapter',n,positions[n.id]));
    await this.commit([{kind:'board.references',boardId:'chapter',refs}]);for(const r of Object.values(this.project.relations))await this.drawRelation('chapter',r);
    await this.addReference('topic','kernel',[80,100]);await this.addReference('topic','image',[480,100]);
    await this.flush();
  }
  analysis(nodeIds:string[]){const nodes=nodeIds.map(id=>this.project.nodes[id]).filter(n=>n&&!n.deletedAt);const text=(n:Knowledge)=>this.doc(n.docId).getBlocks().map(b=>(b as any).text?.toString?.()??(b as any).latex??'').filter(Boolean).join('\n');
    return {schemaVersion:1,batchId:crypto.randomUUID(),projectId:this.project.id,course:this.project.course,nodes:nodes.map(n=>({...n,body:text(n)})),relations:Object.values(this.project.relations).filter(r=>nodeIds.includes(r.source)||nodeIds.includes(r.target)),instructions:'请根据知识内容和关系给出候选建议，不直接修改正式数据。只返回符合示例的 JSON。保留知识 ID、batchId 和各知识点导出时的 revision。没有可靠出处时 evidence 留空，reason 区分推测。',responseExample:{schemaVersion:1,batchId:'替换为本次分析包 batchId',suggestions:[{id:'suggestion-1',nodeId:nodes[0]?.id,baseRevision:nodes[0]?.revision,kind:'update_summary',summary:'候选概要',reason:'说明修改理由',evidence:''}]},relationExample:{id:'suggestion-2',nodeId:nodes[0]?.id,baseRevision:nodes[0]?.revision,kind:'add_relation',targetId:nodes[1]?.id??'目标知识ID',relationType:'prerequisite',reason:'说明建立关系的理由',evidence:''}};}
}
