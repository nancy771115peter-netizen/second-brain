import {parseArgs} from 'node:util';import {mkdtemp,readFile,writeFile,rm,readdir} from 'node:fs/promises';import path from 'node:path';import os from 'node:os';
import {writeArchive,safeArchiveName} from '../server/stream-archive.js';
const {values}=parseArgs({options:{source:{type:'string'},output:{type:'string'}}});if(!values.source||!values.output)throw new Error('需要 --source latest目录 --output 新ZIP路径');
const source=path.resolve(values.source),metadata=JSON.parse(await readFile(path.join(source,'git-package.json'),'utf8')),temporary=await mkdtemp(path.join(os.tmpdir(),'second-brain-git-rebuild-'));
try{
 const entities=[];for(const record of metadata.entityFiles){safeArchiveName(record.file);entities.push({kind:record.kind,id:record.id,value:JSON.parse(await readFile(path.join(source,record.file),'utf8'))});}
 const data={...metadata,entities,entityFiles:undefined},filename=path.join(temporary,'package.json');await writeFile(filename,JSON.stringify(data));const entries=[{name:'package.json',filename}];
 async function walk(directory:string,prefix:string){for(const e of await readdir(directory,{withFileTypes:true})){const name=prefix+e.name;if(e.isDirectory())await walk(path.join(directory,e.name),name+'/');else entries.push({name,filename:path.join(directory,e.name)});}}
 for(const folder of ['docs','readable','history']){try{await walk(path.join(source,folder),folder+'/');}catch(e:any){if(e.code!=='ENOENT')throw e;}}
 await writeArchive(path.resolve(values.output),entries,{kind:'git',projectId:data.projectId,revision:data.revision});console.log(JSON.stringify({output:path.resolve(values.output),attachments:false}));
}finally{await rm(temporary,{recursive:true,force:true});}
