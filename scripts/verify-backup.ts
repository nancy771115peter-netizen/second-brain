import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {unzipSync,strFromU8} from 'fflate';
import * as Y from 'yjs';
import {ProjectStore} from '../server/storage';
const archive=path.resolve(process.argv[2]??''),destination=path.resolve(process.argv[3]??'test-results/github-recovery');
try{await stat(destination);throw new Error('验证目标目录必须尚不存在，避免覆盖现有知识。');}catch(e:any){if(e.code!=='ENOENT')throw e;}
const bytes=await readFile(archive),files=unzipSync(bytes),source=JSON.parse(strFromU8(files['project.json']));
const store=new ProjectStore(destination);await store.init();const restored=await store.restore(bytes,0);
assert.equal(restored.id,source.id);
for(const field of ['nodes','boards','relations','resources','suggestions','docs','course'])assert.deepEqual((restored as any)[field],source[field],field);
assert.deepEqual(restored.audit.slice(0,-1),source.audit);
const native=Object.entries(restored.docs).map(([id,encoded])=>{const doc=new Y.Doc();Y.applyUpdate(doc,Buffer.from(encoded,'base64'));const count=doc.getMap('blocks').size;doc.destroy();if(id!=='__collection')assert.ok(count>0,`原生文档为空: ${id}`);return {id,blocks:count};});
for(const [name,content] of Object.entries(files))if(name.startsWith('assets/'))assert.deepEqual(await store.getBlob(name.slice(7)),Buffer.from(content));
assert.deepEqual(await new ProjectStore(destination).read(),restored);
const report={archive,archiveSha256:createHash('sha256').update(bytes).digest('hex'),destination,projectId:restored.id,sourceRevision:source.revision,knowledgeCount:Object.keys(restored.nodes).length,relationCount:Object.keys(restored.relations).length,boardCount:Object.keys(restored.boards).length,candidateCount:Object.keys(restored.suggestions).length,assetCount:Object.keys(files).filter(k=>k.startsWith('assets/')).length,native,verified:['stable IDs','all native bytes','board references, edges and viewport','knowledge metadata and relations','attachments','candidate and review records','audit history','disk reload']};
await writeFile('test-results/github-recovery-evidence.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
