import {readFile,writeFile,mkdir,stat,readdir} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import path from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {isDeepStrictEqual} from 'node:util';
import {WorkspaceStore} from '../server/workspace-store.js';
import {PackagesV2} from '../server/packages-v2.js';
import {hashFile} from '../server/stream-files.js';

// Read the real upgraded workspace; all restore writes go to a new isolated directory.
const location=JSON.parse(await readFile('test-results/default-upgrade-location.json','utf8'));
const legacy=JSON.parse(await readFile(path.join(location.backup,'data/project.json'),'utf8'));
const url='http://127.0.0.1:4317';
const state=await fetch(`${url}/api/v2/workspace`).then(r=>r.json());
if(state.id!==legacy.id)throw new Error('Project identity changed');
for(const kind of ['nodes','boards','relations','resources'] as const)for(const [id,original] of Object.entries(legacy[kind])){
 const actual=state[kind][id];
 for(const [key,value] of Object.entries(original as any))if(!isDeepStrictEqual(actual?.[key],value))throw new Error(`Legacy field changed: ${kind}/${id}/${key}`);
}
let documents=0;
for(const [id,bytes] of Object.entries(legacy.docs))if(id!=='__collection'){
 const actual=await fetch(`${url}/api/v2/document/${id}`).then(r=>r.json());
 if(actual?.bytes!==bytes)throw new Error(`Native bytes changed: ${id}`);documents++;
}
const preserved=await readdir('data/history');
const exact=await Promise.all(preserved.filter(n=>n.startsWith('legacy-before-v2-')).map(n=>hashFile(path.join('data/history',n))));
if(!exact.some(x=>x.hash.toUpperCase()===location.hash))throw new Error('Exact rollback JSON missing');
const directory=path.resolve(`backups/release-v0.2.0-${Date.now()}`);await mkdir(directory,{recursive:true});
const archives:Record<string,any>={};
for(const kind of ['full','git']){
 const response=await fetch(`${url}/api/v2/export`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind})});
 if(!response.ok)throw new Error('Export request failed');const {id}=await response.json();let status:any;
 do{await new Promise(r=>setTimeout(r,150));status=await fetch(`${url}/api/v2/export/${id}`).then(r=>r.json());}while(status.status==='running');
 if(status.status!=='complete')throw new Error(status.error??'Export failed');
 const result=await fetch(`${url}/api/v2/export/${id}/download`),filename=path.join(directory,`${kind}.zip`);
 if(!result.ok||!result.body)throw new Error('Download failed');await pipeline(Readable.fromWeb(result.body as any),createWriteStream(filename));
 archives[kind]={filename,...await hashFile(filename),job:id};
}
const target=path.resolve(`test-results/default-release-recovery-${Date.now()}`),store=await WorkspaceStore.open(target);
try{
 const packages=new PackagesV2(store),preview=await packages.preview(archives.full.filename);await packages.apply(preview.id,{hash:preview.hash,revision:preview.revision,choices:{}});
 const restored=store.state();
 for(const key of ['id','courses','folders','members','nodes','boards','relations','resources','suggestions','batches'])if(!isDeepStrictEqual((restored as any)[key],state[key]))throw new Error(`Restored metadata changed: ${key}`);
 for(const [id,bytes] of Object.entries(legacy.docs))if(id!=='__collection'&&store.doc(id)?.bytes.toString('base64')!==bytes)throw new Error(`Restored native bytes changed: ${id}`);
 const report={at:new Date().toISOString(),legacyProjectId:legacy.id,legacyRevision:legacy.revision,rollback:location,productionDirectory:path.resolve('data'),courses:Object.keys(state.courses).length,knowledge:Object.keys(state.nodes).length,maps:Object.keys(state.boards).length,nativeDocuments:documents,legacyFieldsAndNativeBytesExact:true,restoreTarget:target,fullRestoreExact:true,archives};
 await writeFile('docs/verification/default-upgrade.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}finally{store.close();}
