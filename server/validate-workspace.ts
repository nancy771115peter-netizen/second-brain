import type {WorkspaceState} from '../src/model-v2.js';
import {DomainError} from './domain.js';

/** Validate the chosen combination, including local fields retained during import. */
export function validateWorkspace(p:WorkspaceState){
 const fail=()=>{throw new DomainError('所选版本的目录、成员或文档引用不匹配，请调整选择后重试。当前项目未改变。');};
 const docs=new Set<string>(),members=new Set<string>();
 const doc=(id:string)=>{if(docs.has(id))fail();docs.add(id);};
 const folder=(courseId:string,id:string|null)=>{if(id&&p.folders[id]?.courseId!==courseId)fail();};
 for(const f of Object.values(p.folders)){if(!p.courses[f.courseId])fail();folder(f.courseId,f.parentId);if(f.parentId&&(f.parentId===f.id||p.folders[f.parentId].parentId))fail();}
 for(const n of Object.values(p.nodes))doc(n.docId);
 for(const m of Object.values(p.members)){if(!p.courses[m.courseId]||!p.nodes[m.nodeId])fail();folder(m.courseId,m.folderId);const key=`${m.courseId}:${m.nodeId}`;if(members.has(key))fail();members.add(key);if(m.noteDocId)doc(m.noteDocId);}
 for(const b of Object.values(p.boards)){if(!p.courses[b.courseId])fail();folder(b.courseId,b.folderId);doc(b.docId);if(b.refs.some(r=>!p.nodes[r.nodeId])||b.edges.some(e=>!p.relations[e.relationId]))fail();}
 for(const r of Object.values(p.relations))if(!p.nodes[r.source]||!p.nodes[r.target]||r.source===r.target)fail();
 for(const r of Object.values(p.resources))if(!p.nodes[r.nodeId])fail();
}
