import { randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import { BoardSchema, NodeSchema, RelationSchema, ResourceSchema, SuggestionBundle, type Project, type Action, type Relation } from '../src/shared.js';
export class DomainError extends Error {constructor(message:string,public status=400,public code?:string){super(message);}}
export function initialProject():Project {
  const now=new Date().toISOString();
  const names=[['linear-map','线性映射','concept','保持向量加法和数乘的映射，是理解核与像的起点。'],['subspace','子空间','concept','向量空间的非空子集，对加法和数乘封闭。'],['kernel','线性变换的核','concept','所有被映到零向量的向量构成的集合：ker T = {v ∈ V | T(v) = 0}。'],['image','线性变换的像','concept','所有输出向量构成的集合：im T = {T(v) | v ∈ V}。'],['rank-nullity','秩—零化度定理','theorem','有限维定义域上，dim ker T + dim im T = dim V。']];
  return {schemaVersion:1,id:randomUUID(),revision:0,updatedAt:now,course:{title:'线性代数 B1',chapter:'第六章 · 线性变换'},nodes:Object.fromEntries(names.map(([id,title,type,summary])=>[id,NodeSchema.parse({id,title,type,summary,docId:`knowledge-${id}`,revision:0})])),relations:{'r1':{id:'r1',source:'linear-map',target:'kernel',type:'prerequisite',description:'核由线性映射的零向量原像定义。'},'r2':{id:'r2',source:'subspace',target:'kernel',type:'prerequisite',description:'核是定义域中的子空间。'},'r3':{id:'r3',source:'kernel',target:'rank-nullity',type:'proof_dependency',description:'定理同时刻画核和像的维数。'},'r4':{id:'r4',source:'image',target:'rank-nullity',type:'proof_dependency',description:'像空间的维数即秩。'}},boards:{chapter:{id:'chapter',title:'线性变换 · 章节图',docId:'board-chapter',refs:[],edges:[]},topic:{id:'topic',title:'核与像 · 专题图',docId:'board-topic',refs:[],edges:[]}},resources:{},suggestions:{},docs:{},audit:[{at:now,action:'创建示例',detail:'示例知识用于操作体验，请结合教材核对和补充。'}]};
}
export function requireNode(p:Project,id:string){const n=p.nodes[id];if(!n||n.deletedAt)throw new DomainError('知识点已删除或不存在，请刷新后处理。');return n;}
export function addRelation(p:Project,r:Relation){
  requireNode(p,r.source);requireNode(p,r.target);if(r.source===r.target)throw new DomainError('关系的起点和终点应为不同知识点。');
  const symmetric=['comparison','error_association'].includes(r.type);
  if(Object.values(p.relations).some(x=>x.id!==r.id&&x.type===r.type&&((x.source===r.source&&x.target===r.target)||(symmetric&&x.source===r.target&&x.target===r.source))))throw new DomainError('这条知识关系已经存在。');
  const old=p.relations[r.id];
  if(!old||JSON.stringify(old)!==JSON.stringify(r))for(const id of new Set([r.source,r.target,...(old?[old.source,old.target]:[])]))p.nodes[id].revision++;
  p.relations[r.id]=r;
}
export function applyActions(original:Project,actions:Action[]):Project {
  const p=structuredClone(original);
  const at=new Date().toISOString();
  const string=(v:unknown)=>z.string().min(1).max(500).parse(v);
  for(const a of actions){
    switch(a.kind){
      case 'node.upsert': {
        const input=z.object({id:z.string(),title:z.string(),type:z.string(),summary:z.string()}).parse(a.node);const old=p.nodes[input.id];
        if(old?.deletedAt)throw new DomainError('请先从回收站恢复这个知识点。');
        p.nodes[input.id]=NodeSchema.parse({...input,docId:old?.docId??`knowledge-${input.id}`,revision:(old?.revision??-1)+1});break;
      }
      case 'node.trash':{const n=requireNode(p,string(a.id));n.deletedAt=at;n.revision++;break;}
      case 'node.restore':{const n=p.nodes[string(a.id)];if(!n)throw new DomainError('知识点不存在。');delete n.deletedAt;n.revision++;break;}
      case 'board.create':{const id=string(a.id);if(p.boards[id])throw new DomainError('地图 ID 已存在。');p.boards[id]=BoardSchema.parse({id,title:a.title,docId:`board-${id}`,refs:[],edges:[]});break;}
      case 'board.references':{
        const board=p.boards[string(a.boardId)];if(!board)throw new DomainError('地图不存在。');
        let viewport=a.viewport as any;
        if(viewport?.center&&!Array.isArray(viewport.center)&&typeof viewport.center.x==='number'&&typeof viewport.center.y==='number')viewport={...viewport,center:[viewport.center.x,viewport.center.y]};
        const updated=BoardSchema.parse({...board,refs:a.refs,edges:a.edges??board.edges,viewport:viewport??board.viewport});
        for(const r of updated.refs)if(!p.nodes[r.nodeId])throw new DomainError('地图引用的知识点不存在。');
        if(new Set(updated.refs.map(r=>r.blockId)).size!==updated.refs.length)throw new DomainError('地图引用重复。');
        for(const e of updated.edges)if(!p.relations[e.relationId])throw new DomainError('地图关系不存在。');
        p.boards[board.id]=updated;break;
      }
      case 'relation.upsert':addRelation(p,RelationSchema.parse(a.relation));break;
      case 'relation.delete':{const rel=p.relations[string(a.id)];if(rel)for(const id of [rel.source,rel.target])p.nodes[id].revision++;delete p.relations[string(a.id)];for(const b of Object.values(p.boards))b.edges=b.edges.filter(e=>e.relationId!==a.id);break;}
      case 'resource.add':{const r=ResourceSchema.parse(a.resource);requireNode(p,r.nodeId);if(r.kind==='link'&&(!r.url||!/^https?:\/\//i.test(r.url)))throw new DomainError('资料链接须使用 http 或 https。');p.resources[r.id]=r;break;}
      case 'resource.delete':delete p.resources[string(a.id)];break;
      case 'suggestions.import':{
        const raw=a.bundle as any;if(Array.isArray(raw?.suggestions)&&raw.suggestions.length>100)throw new DomainError('单批建议不能超过 100 条。');
        const b=SuggestionBundle.parse(raw);
        for(const s of b.suggestions){const key=createHash('sha256').update(`${b.batchId}:${s.id}`).digest('hex');if(!p.suggestions[key])p.suggestions[key]={...s,batchId:b.batchId,status:'pending',importedAt:at};}
        break;
      }
      case 'suggestion.review':{
        const key=string(a.id),s=p.suggestions[key];if(!s)throw new DomainError('建议不存在。');
        if(s.status==='accepted'||s.status==='rejected')throw new DomainError('这条建议已经完成审核，不会再次执行。');
        const status=z.enum(['accepted','rejected','deferred']).parse(a.status);
        if(status==='accepted'){
          const n=requireNode(p,s.nodeId);
          if(n.revision!==s.baseRevision)throw new DomainError('知识点已在导出后修改。请重新导出分析，或拒绝这条过期建议。',409);
          if(s.kind==='update_summary'){n.summary=s.summary!;n.revision++;}
          else addRelation(p,RelationSchema.parse({id:randomUUID(),source:s.nodeId,target:s.targetId,type:s.relationType,description:s.reason}));
        }
        s.status=status;s.reviewedAt=at;s.reviewNote=String(a.note??'');break;
      }
      default:throw new DomainError('不支持的修改操作。');
    }
    p.audit.push({at,action:a.kind,detail:String(a.id??(a.node as any)?.title??'')});
  }
  p.audit=p.audit.slice(-500);return p;
}
