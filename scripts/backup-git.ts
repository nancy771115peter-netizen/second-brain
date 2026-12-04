import {parseArgs} from 'node:util';
import {mkdtemp,mkdir,writeFile,readFile,readdir,copyFile,rm} from 'node:fs/promises';
import path from 'node:path';import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {Readable} from 'node:stream';import {createWriteStream} from 'node:fs';import {pipeline} from 'node:stream/promises';
import {readArchive} from '../server/stream-archive.js';import {safeFileId} from '../server/stream-files.js';
const {values}=parseArgs({options:{repository:{type:'string'},url:{type:'string',default:'http://127.0.0.1:4317'},push:{type:'boolean',default:false}}});
if(!values.repository)throw new Error('请用 --repository 指定已有备份 Git 仓库目录。');
const info=await fetch(`${values.url}/api/info`).then(r=>r.json());
if(info.schemaVersion!==2){await import('./backup-git-v1.js');}
else{
 const repository=path.resolve(values.repository),temporary=await mkdtemp(path.join(os.tmpdir(),'second-brain-git-v2-'));
 function git(args:string[]){const result=spawnSync('git',['-C',repository,...args],{encoding:'utf8',env:{...process.env,GIT_TERMINAL_PROMPT:'0'}});if(result.status!==0)throw new Error(result.stderr||result.stdout||'Git 操作失败');return result.stdout.trim();}
 try{
  git(['rev-parse','--show-toplevel']);
  const response=await fetch(`${values.url}/api/v2/export`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'git'})});if(!response.ok)throw new Error('无法生成无附件版本资料');const {id}=await response.json();
  let status:any;do{await new Promise(r=>setTimeout(r,200));status=await fetch(`${values.url}/api/v2/export/${id}`).then(r=>r.json());}while(status.status==='running');if(status.status!=='complete')throw new Error(status.error??'版本导出失败');
  const download=await fetch(`${values.url}/api/v2/export/${id}/download`);if(!download.ok||!download.body)throw new Error('版本包下载失败');const archive=path.join(temporary,'version.zip');await pipeline(Readable.fromWeb(download.body as any),createWriteStream(archive));
  const extracted=path.join(temporary,'extracted'),manifest=await readArchive(archive,extracted),data=JSON.parse(await readFile(path.join(extracted,'package.json'),'utf8'));if(data.kind!=='git')throw new Error('接口返回的并非无附件版本包');safeFileId(data.projectId);
  if(Object.keys(manifest.files).some(n=>n.startsWith('assets/')||n==='workspace.sqlite'))throw new Error('版本包错误地包含附件或整库数据库');
  const relative=path.join('second-brain-versions',data.projectId),base=path.join(repository,relative),latest=path.join(base,'latest');await mkdir(latest,{recursive:true});const expected=new Set<string>();
  for(const entity of data.entities){const name=`entities/${entity.kind}/${safeFileId(entity.id)}.json`,target=path.join(latest,name);expected.add(name);await mkdir(path.dirname(target),{recursive:true});await writeFile(target,JSON.stringify(entity.value,null,2)+'\n');}
  const metadata={...data,entities:undefined,entityFiles:data.entities.map((e:any)=>({kind:e.kind,id:e.id,file:`entities/${e.kind}/${e.id}.json`}))};expected.add('git-package.json');await writeFile(path.join(latest,'git-package.json'),JSON.stringify(metadata,null,2)+'\n');
  for(const name of Object.keys(manifest.files)){if(name==='package.json')continue;expected.add(name);const target=path.join(latest,name);await mkdir(path.dirname(target),{recursive:true});await copyFile(path.join(extracted,name),target);}
  async function clean(directory:string,prefix=''){for(const e of await readdir(directory,{withFileTypes:true})){const name=prefix+e.name,target=path.join(directory,e.name);if(e.isDirectory())await clean(target,name+'/');else if(!expected.has(name))await rm(target);}}
  await clean(latest);
  await writeFile(path.join(base,'README.md'),`# 第二大脑无附件版本\n\n项目 ${data.projectId}，修订 ${data.revision}。原生文档、实体与历史按稳定文件增量版本化；不含附件字节。\n\n恢复：npx tsx scripts/restore-git-v2.ts --source latest目录 --output recovered.zip\n然后在应用中上传 recovered.zip 并确认恢复。附件缺失会明确报告，须从匹配的完整磁盘备份补齐。\n`);
  git(['add','--',relative]);if(git(['diff','--cached','--name-only','--',relative]))git(['commit','-m',`Backup Second Brain v2 revision ${data.revision}`,'--',relative]);if(values.push)git(['push']);
  await fetch(`${values.url}/api/v2/export/${id}`,{method:'DELETE'});console.log(JSON.stringify({repository,relative,revision:data.revision,commit:git(['rev-parse','HEAD']),pushed:values.push,attachments:false},null,2));
 }finally{await rm(temporary,{recursive:true,force:true});}
}
