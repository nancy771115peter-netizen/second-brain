import { DocCollection, Schema, type Doc } from '@blocksuite/store';
import * as Y from 'yjs';

export type ActiveSnapshot={id:string;generation:number;revision:number;bytes:Uint8Array};
export type ActiveLease={doc:Doc;generation:number;revision:number;token:number;isCurrent:()=>boolean;release:()=>Promise<void>};
type Entry={snapshot:ActiveSnapshot;collection:DocCollection;doc:Doc;token:number;refs:number;dirty:boolean;syncing?:boolean;save?:Promise<void>};
type SaveResult={revision:number};
/** Bounded native editor collections. The external registry, never a global collection root, owns identities. */
export class ActiveDocuments {
  private entries=new Map<string,Entry>();
  private sequence=0;
  private pending=new Map<string,Promise<Entry>>();
  private openTail:Promise<unknown>=Promise.resolve();
  private batch?:Promise<void>;
  constructor(private options:{projectId:string;schema:Schema;load:(id:string)=>Promise<ActiveSnapshot>;save?:(value:ActiveSnapshot)=>Promise<SaveResult>;saveBatch?:(values:ActiveSnapshot[])=>Promise<Record<string,SaveResult>>;initialize?:(doc:Doc)=>void;onChange?:()=>void;configure?:(collection:DocCollection)=>void;retainIdle?:boolean;limit?:number;blobSources?:ConstructorParameters<typeof DocCollection>[0]['blobSources']}){}
  get size(){return this.entries.size;}
  get ids(){return [...this.entries.keys()];}
  get hasDirty(){return [...this.entries.values()].some(e=>e.dirty);}
  get isSaving(){return !!this.batch||[...this.entries.values()].some(e=>!!e.save);}
  snapshots(){return [...this.entries.values()].map(e=>({...e.snapshot,bytes:Y.encodeStateAsUpdate(e.doc.spaceDoc)}));}
  mergeRemote(snapshot:ActiveSnapshot,dirty=true){const e=this.entries.get(snapshot.id);if(!e)return;if(e.snapshot.generation!==snapshot.generation)throw new Error('文档已被替换，不能将旧编辑器合并回正式版本。');const wasDirty=e.dirty;e.syncing=true;try{Y.applyUpdate(e.doc.spaceDoc,snapshot.bytes);}finally{e.syncing=false;}e.snapshot={...snapshot,bytes:Y.encodeStateAsUpdate(e.doc.spaceDoc)};e.dirty=dirty||wasDirty;}
  peek(id:string){return this.entries.get(id)?.doc;}
  async acquire(id:string):Promise<ActiveLease> {
    let e=this.entries.get(id);
    if(!e) {
      let loading=this.pending.get(id);
      if(!loading) {
        loading=this.openTail.then(()=>this.open(id));this.openTail=loading.catch(()=>{});this.pending.set(id,loading);
        loading.finally(()=>this.pending.delete(id)).catch(()=>{});
      }
      e=await loading;
    }
    e.refs++;const entry=e;this.entries.delete(id);this.entries.set(id,e);
    let released=false;
    return {doc:e.doc,generation:e.snapshot.generation,revision:e.snapshot.revision,token:e.token,
      isCurrent:()=>!released&&this.entries.get(id)===entry,
      release:async()=>{if(released)return;released=true;entry.refs--;if(entry.refs===0&&this.entries.get(id)===entry){if(this.options.saveBatch)await this.flush();else await this.flushEntry(entry);if(!this.options.retainIdle&&entry.refs===0)this.dispose(entry);}},
    };
  }
  private async open(id:string) {
    while(this.entries.size>=(this.options.limit??4)){const idle=[...this.entries.values()].find(e=>e.refs===0);if(!idle)throw new Error('请先关闭一个编辑文档，再打开新的文档。');if(this.options.saveBatch)await this.flush();else await this.flushEntry(idle);if(idle.refs!==0||this.entries.get(idle.snapshot.id)!==idle)continue;this.dispose(idle);}
    const snapshot=await this.options.load(id);
    const collection=new DocCollection({id:this.options.projectId,schema:this.options.schema,blobSources:this.options.blobSources});
    this.options.configure?.(collection);
    collection.meta.initialize();
    const doc=collection.createDoc({id});
    try { Y.applyUpdate(doc.spaceDoc,snapshot.bytes);doc.load();doc.resetHistory(); }
    catch(error){collection.dispose();collection.doc.destroy();throw error;}
    const entry:Entry={snapshot,collection,doc,token:++this.sequence,refs:0,dirty:false};
    doc.spaceDoc.on('update',()=>{if(this.entries.get(id)===entry&&!entry.syncing){entry.dirty=true;this.options.onChange?.();}});
    this.entries.set(id,entry);
    if(!doc.root)this.options.initialize?.(doc);
    // NoopDocSource is intentional: the unified save coordinator alone acknowledges durable writes.
    collection.start();return entry;
  }
  private async flushEntry(e:Entry):Promise<void> {
    if(this.entries.get(e.snapshot.id)!==e)return;
    if(e.save){await e.save;return this.flushEntry(e);}
    if(!e.dirty)return;
    e.dirty=false;
    const value={...e.snapshot,bytes:Y.encodeStateAsUpdate(e.doc.spaceDoc)};
    if(!this.options.save)throw new Error('没有配置文档保存适配器。');
    e.save=this.options.save(value).then(result=>{e.snapshot={...value,revision:result.revision};}).catch(error=>{e.dirty=true;throw error;});
    try{await e.save;}finally{e.save=undefined;}
    if(e.dirty)return this.flushEntry(e);
  }
  async flush():Promise<void>{
    if(!this.options.saveBatch){for(const e of this.entries.values())await this.flushEntry(e);return;}
    if(this.batch){await this.batch;return this.flush();}
    const captured=[...this.entries.values()].filter(e=>e.dirty).map(entry=>({entry,value:{...entry.snapshot,bytes:Y.encodeStateAsUpdate(entry.doc.spaceDoc)}}));
    if(!captured.length)return;
    for(const {entry} of captured)entry.dirty=false;
    this.batch=this.options.saveBatch(captured.map(c=>c.value)).then(results=>{
      for(const {entry,value} of captured){if(this.entries.get(value.id)!==entry)continue;const result=results[value.id];if(!result)throw new Error('服务未确认全部文档已耐久保存。');entry.snapshot={...value,revision:result.revision};}
    }).catch(error=>{for(const {entry,value} of captured)if(this.entries.get(value.id)===entry)entry.dirty=true;throw error;});
    try{await this.batch;}finally{this.batch=undefined;}
    if(this.hasDirty)return this.flush();
  }
  /** Only after a confirmed external replacement; obsolete leases cannot submit old bytes. */
  invalidate(id:string){const e=this.entries.get(id);if(e)this.dispose(e);}
  private dispose(e:Entry) {
    this.entries.delete(e.snapshot.id);
    e.collection.forceStop();e.doc.dispose();e.doc.blockCollection.dispose();e.collection.dispose();e.collection.doc.destroy();
  }
}
