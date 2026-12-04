import type {WorkspaceState,CommitResponse} from './model-v2';
/** Publish a new container for every changed entity kind so navigation caches observe commits. */
export function committedState(state:WorkspaceState,response:CommitResponse):WorkspaceState{
 const next={...state,revision:response.revision,epoch:response.epoch},copied=new Set<string>();
 for(const change of response.changes){if(change.kind==='settings')continue;const kind=change.kind;if(!copied.has(kind)){(next as any)[kind]={...(next as any)[kind]};copied.add(kind);}if(change.value===null)delete(next as any)[kind][change.id];else(next as any)[kind][change.id]=change.value;}
 return next;
}
