import {parseArgs} from 'node:util';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {unzipSync,strFromU8} from 'fflate';
import {createHash} from 'node:crypto';
const {values}=parseArgs({options:{repository:{type:'string'},url:{type:'string',default:'http://127.0.0.1:4317'},push:{type:'boolean',default:false}}});
if(!values.repository)throw new Error('请用 --repository 指定已有备份 Git 仓库目录。');
const repository=path.resolve(values.repository);
function git(args:string[]){const result=spawnSync('git',['-C',repository,...args],{encoding:'utf8',env:{...process.env,GIT_TERMINAL_PROMPT:'0'}});if(result.status!==0)throw new Error(result.stderr||result.stdout||'Git 操作失败');return result.stdout.trim();}
git(['rev-parse','--show-toplevel']);
const response=await fetch(`${values.url}/api/backup`);if(!response.ok){const detail=await response.json().catch(()=>({}));throw new Error(detail.error??'请先启动本机工作台，再进行一致快照备份。');}
const archive=new Uint8Array(await response.arrayBuffer()),files=unzipSync(archive),manifest=JSON.parse(strFromU8(files['manifest.json']));
if(manifest.format!=='course-second-brain'||!/^[\w-]+$/.test(manifest.projectId))throw new Error('备份身份不合法。');
const relative=path.join('second-brain-backups',manifest.projectId),base=path.join(repository,relative),latest=path.join(base,'latest');await mkdir(latest,{recursive:true});
for(const [name,bytes] of Object.entries(files)){
 if(name.includes('..')||name.includes('\\')||name.startsWith('/'))throw new Error('备份路径不合法。');
 if(name!=='manifest.json'&&createHash('sha256').update(bytes).digest('hex')!==manifest.files[name])throw new Error(`备份校验失败：${name}`);
 const target=path.resolve(latest,name);if(!target.startsWith(latest+path.sep))throw new Error('备份路径超出项目范围。');await mkdir(path.dirname(target),{recursive:true});await writeFile(target,bytes);
}
const snapshots=path.join(base,'snapshots');await mkdir(snapshots,{recursive:true});const name=`${new Date().toISOString().replace(/[:.]/g,'-')}-r${manifest.revision}.zip`;await writeFile(path.join(snapshots,name),archive);
await writeFile(path.join(base,'README.md'),`# Second Brain 备份\n\n项目 ${manifest.projectId}，最近修订 ${manifest.revision}。\n\n恢复时优先使用 snapshots/ 下的完整 ZIP，在应用「数据与备份」中校验并恢复。latest/ 是最近一次的可审阅展开副本，manifest.json 包含校验值。\n`);
git(['add','--',relative]);
if(git(['diff','--cached','--name-only','--',relative]))git(['commit','-m',`Backup Second Brain revision ${manifest.revision}`,'--',relative]);
if(values.push)git(['push']);
console.log(JSON.stringify({repository,relative,revision:manifest.revision,commit:git(['rev-parse','HEAD']),archive:path.join(snapshots,name),pushed:values.push},null,2));
