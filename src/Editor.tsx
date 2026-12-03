import { useEffect, useRef } from 'react';
import { AffineEditorContainer } from '@blocksuite/presets';
import { GfxController } from '@blocksuite/block-std/gfx';
import type { Runtime } from './runtime';
export function Editor({runtime,docId,boardId,onSelect,onOpen,onNativeSelect}:{runtime:Runtime,docId:string,boardId?:string,onSelect:(id:string)=>void,onOpen:(id:string)=>void,onNativeSelect?:(ids:string[])=>void}){
  const ref=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const editor=new AffineEditorContainer();editor.doc=runtime.doc(docId);editor.mode=boardId?'edgeless':'page';editor.autofocus=false;ref.current!.replaceChildren(editor);
    let dispose:(()=>void)|undefined;
    editor.updateComplete.then(()=>{
      if(!boardId)return;
      const gfx=editor.std.get(GfxController),board=runtime.project.boards[boardId];
      runtime.viewports.set(boardId,gfx);
      if(board.viewport)gfx.viewport.setViewport(board.viewport.zoom,board.viewport.center as [number,number]);
      else requestAnimationFrame(()=>runtime.fit(boardId));
      const selection=gfx.selection.slots.updated.on(()=>{const ids=gfx.selection.selectedIds;onNativeSelect?.(ids);const r=runtime.project.boards[boardId].refs.find(r=>ids.includes(r.blockId));if(r)onSelect(r.nodeId);});
      const doubleClick=()=>{const r=runtime.project.boards[boardId].refs.find(r=>gfx.selection.selectedIds.includes(r.blockId));if(r)onOpen(r.nodeId);};
      editor.addEventListener('dblclick',doubleClick);
      dispose=()=>{selection.dispose();editor.removeEventListener('dblclick',doubleClick);runtime.viewports.delete(boardId);const current=runtime.project.boards[boardId];if(current){void runtime.commit([{kind:'board.references',boardId,refs:current.refs.filter(r=>runtime.doc(docId).hasBlock(r.blockId)),edges:current.edges,viewport:{zoom:gfx.viewport.zoom,center:[gfx.viewport.centerX,gfx.viewport.centerY]}}]).catch(()=>{});}};
    }).catch(e=>{runtime.status='error';runtime.error=`编辑器加载失败：${e.message}`;runtime.emit();});
    return ()=>{dispose?.();editor.remove();};
  },[runtime,docId,boardId]);
  return <div className={boardId?'native-editor native-board':'native-editor native-page'} ref={ref}/>;
}
