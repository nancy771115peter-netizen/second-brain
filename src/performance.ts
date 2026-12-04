/** Opt-in acceptance instrumentation. Records go only to the same loopback service. */
const params=new URLSearchParams(location.search),enabled=params.has('verify'),runId=params.get('runId')??'manual';
let measuring=false,lastMemory=0;
function record(value:Record<string,unknown>){if(!enabled)return;void fetch('/api/v2/verification',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({runId,at:new Date().toISOString(),...value})}).catch(()=>{});}
export function timing(name:string,start:number,context?:string){if(!enabled)return;const ms=performance.now()-start;console.info(`SECOND_BRAIN_TIMING ${JSON.stringify({name,ms,context})}`);record({name,ms,context});if(name.endsWith('-ready'))sampleMemory();}
if(enabled)setInterval(sampleMemory,5000);
function sampleMemory(){
 if(measuring||performance.now()-lastMemory<5000)return;lastMemory=performance.now();const heapBytes=(performance as any).memory?.usedJSHeapSize;
 if(!crossOriginIsolated||typeof (performance as any).measureUserAgentSpecificMemory!=='function'){record({name:'memory',heapBytes,method:'js-heap-only'});return;}
 measuring=true;void (performance as any).measureUserAgentSpecificMemory().then((sample:{bytes:number})=>record({name:'memory',bytes:sample.bytes,heapBytes,method:'measureUserAgentSpecificMemory'})).catch((e:Error)=>record({name:'memory',heapBytes,method:'unavailable',error:e.message.slice(0,300)})).finally(()=>{measuring=false;});
}
