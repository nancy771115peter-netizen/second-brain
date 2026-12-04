import {useEffect,useState} from 'react';
import {Alert,Button,Spin} from 'antd';
import {RuntimeV2,api} from './runtime-v2';
import {GeneralWorkspace} from './GeneralWorkspace';
import type {WorkspaceState} from './model-v2';
export function App(){const [runtime,setRuntime]=useState<RuntimeV2>();const [error,setError]=useState('');
useEffect(()=>{let active=true;api<WorkspaceState>('/api/v2/workspace').then(p=>{if(active)setRuntime(new RuntimeV2(p));}).catch(e=>setError(e.message));return()=>{active=false;};},[]);
if(error)return <div className="boot-error"><Alert type="error" showIcon message="工作区暂时未能打开" description={error}/><Button onClick={()=>location.reload()}>重新连接</Button></div>;
return runtime?<GeneralWorkspace runtime={runtime}/>:<Spin fullscreen tip="正在打开本机知识工作区"/>;
}
