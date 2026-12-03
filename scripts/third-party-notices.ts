import {readFile,writeFile,readdir} from 'node:fs/promises';
import path from 'node:path';
const lock=JSON.parse(await readFile('package-lock.json','utf8'));
const entries=[] as {name:string,version:string,license:string,source:string,text?:string}[];
for(const [location,value] of Object.entries(lock.packages) as [string,any][]){
 if(!location||value.dev||!location.includes('node_modules/'))continue;
 let pkg:any;try{pkg=JSON.parse(await readFile(path.join(location,'package.json'),'utf8'));}catch(e:any){if(e.code==='ENOENT'&&value.optional)continue;throw e;}
 const repository=typeof pkg.repository==='string'?pkg.repository:pkg.repository?.url;
 const source=repository?.replace(/^git\+/,'').replace(/\.git$/,'')??`https://www.npmjs.com/package/${pkg.name}/v/${pkg.version}`;
 const licenseFiles=(await readdir(location)).filter(f=>/^(licen[cs]e|notice|copying)(\.|$)/i.test(f));
 let text='';for(const file of licenseFiles)try{text+=`\n${file}\n${await readFile(path.join(location,file),'utf8')}\n`;}catch{}
 entries.push({name:pkg.name,version:pkg.version,license:pkg.license??value.license??'See upstream',source,text});
}
entries.sort((a,b)=>a.name.localeCompare(b.name)||a.version.localeCompare(b.version));
await writeFile('docs/THIRD_PARTY_NOTICES.md',`# Third-party notices\n\nGenerated from installed production packages and package-lock.json. Upstream source files are unmodified. This catalog records exact package versions and declared licenses; the accompanying THIRD_PARTY_LICENSES.txt preserves license/notice files shipped in installed packages.\n\nBlockSuite packages are MPL-2.0. Source: https://github.com/toeverything/blocksuite (release 0.19.5); exact published sources and integrity are pinned in package-lock.json. Full license: https://www.mozilla.org/MPL/2.0/. Source is also included in installed @blocksuite package src directories. No whole AFFiNE or Nodum application is redistributed.\n\n| Package | Version | Declared license | Source |\n| --- | --- | --- | --- |\n`+entries.map(e=>`| ${e.name} | ${e.version} | ${e.license} | [upstream](${e.source}) |`).join('\n')+'\n');
await writeFile('docs/THIRD_PARTY_LICENSES.txt',entries.filter(e=>e.text).map(e=>`=== ${e.name}@${e.version} (${e.license}) ===\nSource: ${e.source}\n${e.text}`).join('\n'));
console.log(`Recorded ${entries.length} production package notices.`);
