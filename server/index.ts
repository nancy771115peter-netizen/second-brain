import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createWorkspaceApp,workspaceError } from './workspace-app.js';
import { WorkspaceStore } from './workspace-store.js';
import {installVerification} from './verification.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const directory=path.resolve(process.env.SECOND_BRAIN_DATA_DIR??path.join(root,'data'));
const store=await WorkspaceStore.open(directory);
const app=createWorkspaceApp(store);const port=Number(process.env.PORT??4317);
if(process.env.SECOND_BRAIN_VERIFICATION==='1')installVerification(app,store,express.json);
app.post('/api/shutdown',express.json(),async(req,res)=>{if(!req.is('application/json'))return res.sendStatus(415);await store.serial(async()=>{});res.json({stopping:true});setTimeout(stop,200);});
if(process.argv.includes('--production')){app.use((_req,res,next)=>{res.setHeader('Content-Security-Policy',"default-src 'self' blob: data:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'");res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');next();});app.use(express.static(path.join(root,'dist')));app.get('/{*path}',(_req,res)=>res.sendFile(path.join(root,'dist/index.html')));}
else {const {createServer}=await import('vite');const vite=await createServer({root,server:{middlewareMode:true},appType:'spa'});app.use(vite.middlewares);}
app.use(workspaceError);
const server=app.listen(port,'127.0.0.1',()=>console.log(`Second Brain ready: http://127.0.0.1:${port}\nData: ${directory}`));
function stop(){server.close(()=>{store.close();process.exit(0);});setTimeout(()=>process.exit(0),5000).unref();}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
