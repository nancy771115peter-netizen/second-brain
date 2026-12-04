import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {WorkspaceStore} from '../server/workspace-store.js';
import {PackagesV2} from '../server/packages-v2.js';

const receipt=JSON.parse(await readFile('test-results/final-github-retrieved.json','utf8'));
const original=path.resolve('test-results/final-github-staging'),retrieved=path.resolve('test-results/final-github-retrieved');
for(const f of receipt.files){
 const bytes=Buffer.from(f.content.replace(/\s/g,''),'base64'),source=await readFile(path.join(original,f.path));
 if(!bytes.equals(source))throw new Error(`Remote bytes differ: ${f.path}`);
 const filename=path.join(retrieved,f.path);await mkdir(path.dirname(filename),{recursive:true});await writeFile(filename,bytes);
}
const projectId='7dda4bd8-b1fc-4911-8718-ff0730e0a85b',latest=path.join(retrieved,'second-brain-versions',projectId,'latest'),archive=path.join(retrieved,'rebuilt.zip');
const rebuild=spawnSync(process.execPath,['--import','tsx','scripts/restore-git-v2.ts','--source',latest,'--output',archive],{encoding:'utf8'});
if(rebuild.status!==0)throw new Error(rebuild.stderr||rebuild.stdout);
const target=path.resolve(`test-results/final-github-recovery-${Date.now()}`),store=await WorkspaceStore.open(target);
try{
 const packages=new PackagesV2(store),preview=await packages.preview(archive);await packages.apply(preview.id,{hash:preview.hash,revision:preview.revision,choices:{}});
 const metadata=JSON.parse(await readFile(path.join(latest,'git-package.json'),'utf8')),state=store.state();
 for(const e of metadata.entityFiles)if(!isDeepStrictEqual((state as any)[e.kind][e.id],JSON.parse(await readFile(path.join(latest,e.file),'utf8'))))throw new Error(`Entity differs: ${e.id}`);
 for(const d of metadata.documents)if(!store.doc(d.id)?.bytes.equals(await readFile(path.join(latest,'docs',`${d.id}.bin`))))throw new Error(`Native differs: ${d.id}`);
 const report={at:new Date().toISOString(),repository:'nancy771115peter-netizen/ai-projects',branch:'codex/second-brain-backup',commit:receipt.commit,projectId,revision:metadata.revision,retrievedFiles:receipt.files.length,allUploadedBytesMatch:true,entitiesAndNativeRestoreExact:true,courses:Object.keys(state.courses).length,knowledge:Object.keys(state.nodes).length,maps:Object.keys(state.boards).length,documents:metadata.documents.length,missingAssets:preview.missingAssets,attachmentBytesIncluded:false,target};
 await writeFile('docs/verification/release-knowledge-backup.json',JSON.stringify(report,null,2)+'\n');console.log(report);
}finally{store.close();}
