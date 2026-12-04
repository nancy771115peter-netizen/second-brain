import {useEffect,useRef,useState} from 'react';
import {Alert,Spin} from 'antd';
import {AffineEditorContainer} from '@blocksuite/presets';
import {GfxController} from '@blocksuite/block-std/gfx';
import type {RuntimeV2} from './runtime-v2';
import {timing} from './performance';
export function EditorV2({runtime:r,docId,boardId,onSelect,onOpen,onNativeSelect}:{runtime:RuntimeV2;docId:string;boardId?:string;onSelect?:(id:string)=>void;onOpen?:(id:string)=>void;onNativeSelect?:(ids:string[])=>void}){
 const host=useRef<HTMLDivElement>(null);const [loading,setLoading]=useState(true),[error,setError]=useState('');
 useEffect(()=>{const started=r.navigationTimes.get(docId)??performance.now();r.navigationTimes.delete(docId);let disposed=false,cleanup:(()=>Promise<void>)|undefined;
  r.pool.acquire(docId).then(async lease=>{
   timing('native-loaded',started);
   if(disposed){await lease.release();return;}
   if(boardId)r.syncBoard(boardId);const epoch=r.state.epoch,editor=new AffineEditorContainer();editor.doc=lease.doc;editor.mode=boardId?'edgeless':'page';editor.autofocus=false;host.current!.replaceChildren(editor);timing('native-attached',started);
   let selection:{dispose:()=>void}|undefined,gfx:any;
   cleanup=async()=>{selection?.dispose();if(boardId)r.viewports.delete(boardId);editor.remove();try{
    if(boardId&&gfx&&lease.isCurrent()&&epoch===r.state.epoch){const board=r.state.boards[boardId];await r.commit([{kind:'board.update',id:boardId,patch:{refs:board.refs.filter(ref=>lease.doc.hasBlock(ref.blockId)),edges:board.edges,viewport:{zoom:gfx.viewport.zoom,center:[gfx.viewport.centerX,gfx.viewport.centerY]}}}]);}
    await lease.release();
   }catch(e){r.status='error';r.error=(e as Error).message;r.emit();}};
   await editor.updateComplete;if(disposed||!lease.isCurrent())return;timing('native-constructed',started);const attachmentService=editor.std.getService('affine:attachment');if(attachmentService)attachmentService.maxFileSize=500_000_000;setLoading(false);requestAnimationFrame(()=>{timing('native-first-frame',started);setTimeout(()=>{if(!disposed){editor.setAttribute('data-ready','true');timing(boardId?'board-ready':'detail-ready',started,boardId??docId);}},0);});
   if(boardId){gfx=editor.std.get(GfxController);r.viewports.set(boardId,gfx);const board=r.state.boards[boardId];if(board.viewport)gfx.viewport.setViewport(board.viewport.zoom,board.viewport.center as [number,number]);else requestAnimationFrame(()=>{if(!disposed)r.fit(boardId);});
    selection=gfx.selection.slots.updated.on(()=>{onNativeSelect?.(gfx.selection.selectedIds);const ref=r.state.boards[boardId].refs.find(x=>gfx.selection.selectedIds.includes(x.blockId));if(ref)onSelect?.(ref.nodeId);});editor.addEventListener('dblclick',()=>{const ref=r.state.boards[boardId].refs.find(x=>gfx.selection.selectedIds.includes(x.blockId));if(ref)onOpen?.(ref.nodeId);});}
  }).catch(e=>{if(!disposed){setError(e.message);setLoading(false);}});
  return()=>{disposed=true;void cleanup?.();};
 },[r,docId,boardId,r.state.epoch]);
 return <div className={boardId?'native-editor native-board':'native-editor native-page'}>{loading&&<Spin tip="正在加载当前文档"/>}{error&&<Alert type="error" title={error}/>}<div ref={host} style={{height:'100%'}}/></div>;
}
