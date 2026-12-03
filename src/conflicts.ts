import type {Action,Project} from './shared';
import {nodeLabels,relationLabels} from './shared';
import * as Y from 'yjs';
export function rebaseActions(base:Project,latest:Project,actions:Action[]):Action[]{
 return actions.map(original=>{const a=structuredClone(original);
  if(a.kind==='node.upsert'||a.kind==='relation.upsert'){
   const field=a.kind==='node.upsert'?'node':'relation',records=field==='node'?'nodes':'relations',local=a[field] as any,old=(base[records] as any)[local.id],remote=(latest[records] as any)[local.id];
   if(old&&remote)for(const key of field==='node'?['title','type','summary']:['source','target','type','description'])if(local[key]===old[key])local[key]=remote[key];
  }
  if(a.kind==='board.references'){
   const old=base.boards[String(a.boardId)],remote=latest.boards[String(a.boardId)];if(!old||!remote)return a;
   for(const field of ['refs','edges'] as const){if(!Array.isArray(a[field]))continue;const key=field==='refs'?'blockId':'elementId',local=a[field] as any[],before=old[field] as any[],disk=remote[field] as any[];
    const removed=new Set(before.filter(b=>!local.some(l=>l[key]===b[key])).map(b=>b[key]));const changed=local.filter(l=>!before.some(b=>b[key]===l[key]&&JSON.stringify(b)===JSON.stringify(l)));
    a[field]=[...disk.filter(d=>!removed.has(d[key])&&!changed.some(l=>l[key]===d[key])),...changed];
   }
   if(JSON.stringify(a.viewport)===JSON.stringify(old.viewport)||a.viewport===undefined)a.viewport=remote.viewport;
  }
  return a;
 });
}
export function nativePlain(encoded?:string){if(!encoded)return '';const d=new Y.Doc();try{Y.applyUpdate(d,Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)));const blocks=d.getMap<any>('blocks').toJSON();const visited=new Set<string>();const walk=(id:string):string=>{if(visited.has(id))return '';visited.add(id);const b=blocks[id];if(!b)return '';return [b['prop:text']??'',b['prop:latex']??'',...(b['sys:children']??[]).map(walk)].filter(Boolean).join('\n');};const root=Object.keys(blocks).find(id=>blocks[id]['sys:flavour']==='affine:page');return root?walk(root):'';}finally{d.destroy();}}
function nativeTitle(encoded?:string):string|undefined{if(!encoded)return;const d=new Y.Doc();try{Y.applyUpdate(d,Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)));const blocks=d.getMap<any>('blocks').toJSON();const root=Object.values(blocks).find((b:any)=>b['sys:flavour']==='affine:page') as any;return root?.['prop:title'];}finally{d.destroy();}}
export type ConflictDifference={name:string,local:string,disk:string,both:boolean};
export function conflictDifferences(base:Project,latest:Project,docs:Record<string,string>,actions:Action[]):ConflictDifference[]{
 const result:ConflictDifference[]=[];const add=(name:string,local:unknown,disk:unknown,before:unknown)=>{if(local===disk)return;result.push({name,local:String(local??'不存在'),disk:String(disk??'不存在'),both:local!==before&&disk!==before});};
 for(const id of new Set([...Object.keys(base.nodes),...Object.keys(latest.nodes)])){
  const old=base.nodes[id],remote=latest.nodes[id],proposed=actions.filter(a=>a.kind==='node.upsert'&&(a.node as any)?.id===id).at(-1)?.node as any,local=proposed??old;const localTitle=old&&nativeTitle(docs[old.docId]);const displayLocal=localTitle===undefined?local:{...local,title:localTitle};const name=local?.title??remote?.title??id;
  for(const [key,label] of [['title','名称'],['summary','概要'],['type','类型'],['deletedAt','回收站状态']] as const){const format=(v:any)=>key==='type'?nodeLabels[v as keyof typeof nodeLabels]??v:key==='deletedAt'?(v?'回收站':'正常'):v;add(`${name} · ${label}`,format(displayLocal?.[key]),format(remote?.[key]),format(old?.[key]));}
  const docId=old?.docId??remote?.docId;if(docId)add(`${name} · 正文`,nativePlain(docs[docId]??base.docs[docId]),nativePlain(latest.docs[docId]),nativePlain(base.docs[docId]));
 }
 const relation=(p:Project,r:any)=>r?`${p.nodes[r.source]?.title??r.source} → ${p.nodes[r.target]?.title??r.target}\n${relationLabels[r.type as keyof typeof relationLabels]}：${r.description}`:'不存在';
 for(const id of new Set([...Object.keys(base.relations),...Object.keys(latest.relations)])){const staged=actions.filter(a=>a.kind==='relation.upsert'&&(a.relation as any)?.id===id).at(-1)?.relation;add('知识关系',relation(base,staged??base.relations[id]),relation(latest,latest.relations[id]),relation(base,base.relations[id]));}
 for(const id of new Set([...Object.keys(base.boards),...Object.keys(latest.boards)])){const old=base.boards[id],remote=latest.boards[id];add('知识地图',old?.title,remote?.title,old?.title);if(old&&remote&&JSON.stringify(old.refs)!==JSON.stringify(remote.refs))add(`${remote.title} · 知识引用`,old.refs.map(r=>base.nodes[r.nodeId]?.title??r.nodeId).join('、'),remote.refs.map(r=>latest.nodes[r.nodeId]?.title??r.nodeId).join('、'),old.refs.map(r=>base.nodes[r.nodeId]?.title??r.nodeId).join('、'));if(old&&remote&&(docs[old.docId]??base.docs[old.docId])!==latest.docs[old.docId])result.push({name:`${remote.title} · 画布`,local:'保留本页画布草稿，含便签、笔迹与卡片位置。',disk:'磁盘画布状态与本页不同，将由原生 Yjs 合并；同一对象的位置冲突请合并后核对。',both:!!docs[old.docId]&&base.docs[old.docId]!==latest.docs[old.docId]});}
 return result;
}
