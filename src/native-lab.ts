import { Schema, Text } from '@blocksuite/store';
import { AffineSchemas, type SurfaceBlockModel } from '@blocksuite/blocks';
import { AffineEditorContainer } from '@blocksuite/presets';
import { effects } from '@blocksuite/presets/effects';
import { effects as blockEffects } from '@blocksuite/blocks/effects';
import { ActiveDocuments, type ActiveLease } from './active-documents';
import '@toeverything/theme/style.css';import 'katex/dist/katex.min.css';
blockEffects();effects();
const decode=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const encode=(v:Uint8Array)=>{let s='';for(let i=0;i<v.length;i+=8192)s+=String.fromCharCode(...v.subarray(i,i+8192));return btoa(s);};
const api=async(url:string,options?:RequestInit)=>{const r=await fetch(url,options);if(!r.ok)throw new Error(await r.text());return r.json();};
let loads:string[]=[];
const pool=new ActiveDocuments({projectId:'isolated-stage0',schema:new Schema().register(AffineSchemas),limit:4,
 load:async id=>{loads.push(id);const d=await api(`/lab/doc/${id}`);return {...d,bytes:decode(d.bytes)};},
 save:async d=>api(`/lab/doc/${d.id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({...d,bytes:encode(d.bytes)})}),
 blobSources:{main:{name:'lab-files',readonly:false,get:async id=>{const r=await fetch(`/lab/blob/${id}`);return r.ok?r.blob():null;},set:async(id,blob)=>{const r=await fetch(`/lab/blob/${id}`,{method:'PUT',body:blob});if(!r.ok)throw new Error('attachment failed');return id;},delete:async()=>{},list:async()=>[]}},
});
document.body.innerHTML='<style>body{margin:24px;font-family:system-ui}button{padding:10px;margin:8px}#editor{height:650px;border:1px solid #aaa}pre{white-space:pre-wrap}</style><h1>隔离原生文档验证</h1><p>12000 知识正文＋12000 本课笔记＋180 地图；不连接用户数据。</p><button id="run">运行原生回归</button><button id="body">显示共享正文</button><button id="note">显示本课笔记</button><button id="board">显示地图</button><button id="close">关闭并保存</button><pre id="result">准备就绪</pre><div id="editor"></div>';
const result=document.querySelector('#result')!;let current:ActiveLease|undefined,editor:AffineEditorContainer|undefined;
const assert=(value:unknown,message:string)=>{if(!value)throw new Error(message);};
async function close(){editor?.remove();editor=undefined;await current?.release();current=undefined;}
async function show(id:string,board=false){await close();current=await pool.acquire(id);editor=new AffineEditorContainer();editor.doc=current.doc;editor.mode=board?'edgeless':'page';editor.autofocus=false;document.querySelector('#editor')!.replaceChildren(editor);await editor.updateComplete;result.textContent=`显示 ${id}；活跃 ${pool.size}；累计读取 ${loads.length}`;}
async function run(){
 await close();loads=[];const before=await api('/lab/info');const started=performance.now();const catalog=await api('/lab/catalog');assert(catalog.length===24180,'catalog size');
 assert((await api('/lab/info')).reads===before.reads,'catalog loaded bodies');
 const body=await pool.acquire('knowledge-0');assert(loads.length===1&&pool.size===1,'opening one loaded other docs');
 const shared=await pool.acquire('knowledge-0');assert(shared.doc===body.doc,'shared identity');await shared.release();
 const paragraph=body.doc.getBlocksByFlavour('affine:paragraph').find(b=>(b.model as any).text)?.model as any;assert(paragraph,'paragraph missing');
 const original=paragraph.text.toString();body.doc.captureSync();body.doc.updateBlock(paragraph,{text:new Text('阶段0正文回归')});body.doc.captureSync();body.doc.undo();assert(paragraph.text.toString()===original,'undo failed');body.doc.redo();assert(paragraph.text.toString()==='阶段0正文回归','redo failed');
 assert(body.doc.getBlocksByFlavour('affine:latex').length>0,'math missing');
 const note=await pool.acquire('course-note-0');const p=note.doc.getBlocksByFlavour('affine:paragraph')[0].model;note.doc.updateBlock(p,{text:new Text('只属于本课的补充笔记')});
 assert(paragraph.text.toString()==='阶段0正文回归','course note changed shared body');
 const board=await pool.acquire('board-0');const surface=board.doc.getBlocksByFlavour('affine:surface')[0].model as SurfaceBlockModel;
 const penId=surface.addElement({type:'brush',points:[[0,0],[30,25],[60,10]],color:'#123456',lineWidth:4});
 const png=decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==');
 await body.doc.blobSync.set('stage0-image',new Blob([png as BlobPart],{type:'image/png'}));
 const parent=body.doc.getBlocksByFlavour('affine:note')[0].model;
 const imageId=body.doc.addBlock('affine:image',{sourceId:'stage0-image',width:64,height:64},parent.id);
 await pool.flush();const image=(body.doc.getBlockById(imageId) as any).sourceId;assert(image==='stage0-image','native image reference');
 await body.release();assert(!body.isCurrent(),'obsolete lease still current');await note.release();await board.release();assert(pool.size===0,'close did not release collection');
 const reopened=await pool.acquire('knowledge-0');assert(reopened.doc.getBlockById(paragraph.id)?.id===paragraph.id,'native block identity');assert((reopened.doc.getBlockById(paragraph.id) as any).text.toString()==='阶段0正文回归','body reload differs');assert(await reopened.doc.blobSync.get('stage0-image'),'image blob missing');await reopened.release();
 const map=await pool.acquire('board-0');assert((map.doc.getBlocksByFlavour('affine:surface')[0].model as SurfaceBlockModel).hasElementById(penId),'pen lost');await map.release();
 const after=await api('/lab/info');const evidence={at:new Date().toISOString(),catalogCount:catalog.length,loads,firstOpenReads:1,peakActive:3,activeAfterClose:pool.size,undoRedo:true,math:true,image:true,pen:true,sharedIdentity:true,independentCourseNote:true,elapsedMs:performance.now()-started,browserMemory:(performance as any).memory?{usedJSHeapSize:(performance as any).memory.usedJSHeapSize,totalJSHeapSize:(performance as any).memory.totalJSHeapSize}:null,before,after};
 await api('/lab/evidence',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(evidence)});result.textContent=JSON.stringify(evidence,null,2);
}
function bind(selector:string,fn:()=>Promise<void>){document.querySelector(selector)!.addEventListener('click',()=>{fn().catch(e=>{result.textContent=`FAILED: ${e.stack}`;});});}
bind('#run',run);bind('#body',()=>show('knowledge-0'));bind('#note',()=>show('course-note-0'));bind('#board',()=>show('board-0',true));bind('#close',async()=>{await close();result.textContent=`全部关闭；活跃 ${pool.size}`;});
