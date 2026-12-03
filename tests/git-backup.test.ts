import {it,expect} from 'vitest';
import {mkdtemp,mkdir,readFile,readdir,rm} from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {execFile} from 'node:child_process';import {promisify} from 'node:util';
import {ProjectStore} from '../server/storage';import {createApp} from '../server/app';
import nativeFixture from './fixtures/native-project.json';import type {Project} from '../src/shared';
const exec=promisify(execFile);
it('backs up through real Git commits and push, clones the remote, and restores native identity from the committed archive',async()=>{
 const tmp=await mkdtemp(path.join(os.tmpdir(),'second-brain-git-'));const source=new ProjectStore(path.join(tmp,'source'));await source.init();await source.write(nativeFixture as Project);
 const server=createApp(source).listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
 const git=async(...args:string[])=>exec('git',args,{env:{...process.env,GIT_TERMINAL_PROMPT:'0'}});
 try{
 const remote=path.join(tmp,'remote.git'),repo=path.join(tmp,'repo'),retrieved=path.join(tmp,'retrieved');await git('init','--bare','--initial-branch=main',remote);await git('init','--initial-branch=main',repo);await git('-C',repo,'config','user.name','Backup Test');await git('-C',repo,'config','user.email','backup-test@localhost');await git('-C',repo,'commit','--allow-empty','-m','Initialize backup test');await git('-C',repo,'remote','add','origin',remote);await git('-C',repo,'push','-u','origin','main');
 const address=server.address() as any;await exec(process.execPath,['--import','tsx',path.resolve('scripts/backup-git.ts'),'--repository',repo,'--url',`http://127.0.0.1:${address.port}`,'--push'],{cwd:process.cwd(),env:{...process.env,GIT_TERMINAL_PROMPT:'0'}});
 await git('clone',remote,retrieved);const snapshots=path.join(retrieved,'second-brain-backups',nativeFixture.id,'snapshots');const files=await readdir(snapshots);expect(files).toHaveLength(1);const restoredStore=new ProjectStore(path.join(tmp,'restored'));await restoredStore.init();const restored=await restoredStore.restore(await readFile(path.join(snapshots,files[0])),0);expect(restored.nodes).toEqual(nativeFixture.nodes);expect(restored.docs).toEqual(nativeFixture.docs);expect(restored.boards).toEqual(nativeFixture.boards);
 }finally{await new Promise<void>(r=>server.close(()=>r()));await rm(tmp,{recursive:true,force:true});}
},30000);
