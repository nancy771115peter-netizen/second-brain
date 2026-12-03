import {useEffect,useState} from 'react';
import {Alert,Button,Spin} from 'antd';
import {Runtime,request} from './runtime';
import {Workspace} from './Workspace';
import type {Project} from './shared';
export function App(){const [runtime,setRuntime]=useState<Runtime>();const [error,setError]=useState('');
useEffect(()=>{let active=true;request<Project>('/api/project').then(async p=>{const r=new Runtime(p);await r.seed();if(active)setRuntime(r);}).catch(e=>setError(e.message));return()=>{active=false;};},[]);
if(error)return <div className="boot-error"><Alert type="error" showIcon message="工作区暂时未能打开" description={error}/><Button onClick={()=>location.reload()}>重新连接</Button></div>;
return runtime?<Workspace runtime={runtime}/>:<Spin fullscreen tip="正在打开本机知识工作区"/>;
}
