import Database from 'better-sqlite3';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import * as Y from 'yjs';
import { DomainError } from './domain.js';

export type DocumentKind = 'knowledge' | 'board' | 'course-note';
export type DocumentRecord = { id:string; kind:DocumentKind; ownerId:string; generation:number; revision:number; bytes:Buffer; hash:string };
export type DocumentWrite = { id:string; kind:DocumentKind; ownerId:string; generation:number; expectedRevision:number; bytes:Uint8Array };
const digest=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');

/** Native snapshots live outside BlockSuite's active collection. No browser cache is authoritative. */
export class DocumentStore {
  readonly db:Database.Database;
  reads=0;
  constructor(readonly filename:string) {
    this.db=new Database(filename);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = FULL');
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, epoch INTEGER NOT NULL);
      INSERT OR IGNORE INTO state VALUES (1,0,1);
      CREATE TABLE IF NOT EXISTS entities (kind TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY(kind,id));
      CREATE TABLE IF NOT EXISTS documents (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('knowledge','board','course-note')),
        ownerId TEXT NOT NULL, generation INTEGER NOT NULL, revision INTEGER NOT NULL, bytes BLOB NOT NULL, hash TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS document_history (
        id TEXT NOT NULL, generation INTEGER NOT NULL, revision INTEGER NOT NULL, bytes BLOB NOT NULL, hash TEXT NOT NULL,
        reason TEXT NOT NULL, PRIMARY KEY(id,generation,revision,hash)
      );
      CREATE TABLE IF NOT EXISTS commits (revision INTEGER PRIMARY KEY, at TEXT NOT NULL, detail TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS documents_owner ON documents(kind,ownerId);
    `);
    // Restoring independent branches can bring different bytes at the same historic revision.
    if(!(this.db.pragma('table_info(document_history)') as {name:string;pk:number}[]).find(c=>c.name==='hash')?.pk)this.db.transaction(()=>{
      this.db.exec(`ALTER TABLE document_history RENAME TO document_history_v1;
        CREATE TABLE document_history (id TEXT NOT NULL,generation INTEGER NOT NULL,revision INTEGER NOT NULL,bytes BLOB NOT NULL,hash TEXT NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(id,generation,revision,hash));
        INSERT INTO document_history SELECT * FROM document_history_v1;
        DROP TABLE document_history_v1;`);
    }).immediate();
  }
  static async open(directory:string) { await mkdir(directory,{recursive:true});return new DocumentStore(path.join(directory,'workspace.sqlite')); }
  state():{revision:number;epoch:number} { return this.db.prepare('SELECT revision,epoch FROM state WHERE id=1').get() as {revision:number;epoch:number}; }
  list() { return this.db.prepare('SELECT id,kind,ownerId,generation,revision,hash,length(bytes) AS size FROM documents ORDER BY id').all(); }
  read(id:string):DocumentRecord|undefined { this.reads++;return this.db.prepare('SELECT * FROM documents WHERE id=?').get(id) as DocumentRecord|undefined; }
  commit(input:{expectedRevision:number;epoch:number;documents:DocumentWrite[];entities?:{kind:string;id:string;value:unknown}[]}) {
    // Validate bytes before the transaction; an invalid last document cannot partially commit earlier ones.
    if(new Set(input.documents.map(d=>d.id)).size!==input.documents.length)throw new DomainError('同一提交包含重复文档。');
    for(const d of input.documents) {
      if(!/^[a-zA-Z0-9_-]{1,200}$/.test(d.id)||d.bytes.length>15_000_000)throw new DomainError('文档标识或大小不合法。');
      const native=new Y.Doc();try { Y.applyUpdate(native,d.bytes); } catch { throw new DomainError('原生文档损坏。'); } finally { native.destroy(); }
    }
    return this.db.transaction(()=>{
      const state=this.state();
      if(state.epoch!==input.epoch)throw new DomainError('编辑会话已经失效，请保留草稿并重新载入。',409,'STALE_SESSION');
      if(state.revision!==input.expectedRevision)throw new DomainError('项目已被其他窗口更新。',409,'REVISION_CONFLICT');
      const upsert=this.db.prepare(`INSERT INTO documents VALUES (@id,@kind,@ownerId,@generation,@revision,@bytes,@hash)
        ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,bytes=excluded.bytes,hash=excluded.hash`);
      for(const d of input.documents) {
        const old=this.db.prepare('SELECT * FROM documents WHERE id=?').get(d.id) as DocumentRecord|undefined;
        if(old && (old.generation!==d.generation || old.revision!==d.expectedRevision))throw new DomainError('文档已被替换或更新，旧编辑器不能回写。',409,'STALE_DOCUMENT');
        if(!old && (d.generation!==1 || d.expectedRevision!==0))throw new DomainError('新文档基线不正确。',409,'STALE_DOCUMENT');
        if(old && (old.kind!==d.kind || old.ownerId!==d.ownerId))throw new DomainError('不能改变文档的身份或类别。');
        const bytes=Buffer.from(d.bytes),hash=digest(bytes);
        if(old?.hash===hash)continue;
        if(old)this.preserve(old,'edit');
        upsert.run({...d,bytes,hash,revision:(old?.revision??0)+1});
      }
      const entity=this.db.prepare('INSERT INTO entities VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET json=excluded.json');
      for(const e of input.entities??[])entity.run(e.kind,e.id,JSON.stringify(e.value));
      const revision=state.revision+1;
      this.db.prepare('UPDATE state SET revision=? WHERE id=1').run(revision);
      this.db.prepare('INSERT INTO commits VALUES (?,?,?)').run(revision,new Date().toISOString(),JSON.stringify({documents:input.documents.map(d=>d.id),entities:input.entities?.map(e=>e.id)??[]}));
      return {revision,epoch:state.epoch};
    }).immediate();
  }
  private preserve(d:DocumentRecord,reason:string) { this.db.prepare('INSERT OR IGNORE INTO document_history VALUES (?,?,?,?,?,?)').run(d.id,d.generation,d.revision,d.bytes,d.hash,reason); }
  /** Exact snapshot replacement, deliberately does not merge the discarded Yjs history. */
  replace(id:string,bytes:Uint8Array,expectedRevision:number,epoch:number) {
    const native=new Y.Doc();try { Y.applyUpdate(native,bytes); } finally { native.destroy(); }
    return this.db.transaction(()=>{
      const state=this.state();if(state.revision!==expectedRevision||state.epoch!==epoch)throw new DomainError('替换预览已过期。',409,'STALE_SESSION');
      const old=this.db.prepare('SELECT * FROM documents WHERE id=?').get(id) as DocumentRecord|undefined;
      if(!old)throw new DomainError('文档不存在。');
      this.preserve(old,'replace');
      this.db.prepare('UPDATE documents SET bytes=?,hash=?,generation=generation+1,revision=revision+1 WHERE id=?').run(Buffer.from(bytes),digest(bytes),id);
      this.db.prepare('UPDATE state SET revision=revision+1,epoch=epoch+1 WHERE id=1').run();
      const next=this.state();this.db.prepare('INSERT INTO commits VALUES (?,?,?)').run(next.revision,new Date().toISOString(),JSON.stringify({replace:id}));return next;
    }).immediate();
  }
  async snapshot(filename:string) {
    await this.db.backup(filename);
    const copy=new Database(filename,{readonly:true,fileMustExist:true});
    try { return copy.prepare('SELECT revision,epoch FROM state WHERE id=1').get() as {revision:number;epoch:number}; } finally { copy.close(); }
  }
  close() { this.db.close(); }
}
