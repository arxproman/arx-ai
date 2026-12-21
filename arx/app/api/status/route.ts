import { NextResponse } from 'next/server';
export const dynamic='force-dynamic';
const env=process.env;
const services:Record<string,string>={
 chat:env.ARX_CHAT_SERVICE_URL||'http://127.0.0.1:17771',
 voice:env.ARX_VOICE_SERVICE_URL||'http://127.0.0.1:5001',
 vision:env.ARX_VISION_SERVICE_URL||'http://127.0.0.1:5002',
 draw:env.ARX_DRAW_SERVICE_URL||'http://127.0.0.1:5004',
 xray:env.ARX_XRAY_SERVICE_URL||'http://127.0.0.1:5005',
 auth:env.ARX_AUTH_SERVICE_URL||'http://127.0.0.1:5006',
 Ollama:env.ARX_OLLAMA_URL||'http://127.0.0.1:11434'
};
export async function GET(){
 const model=env.ARX_OLLAMA_MODEL||'qwen2.5:1.5b';
 let installed=false;
 const entries=await Promise.all(Object.entries(services).map(async ([name,base])=>{
   try{
     const res=await fetch(base+(name==='Ollama'?'/api/tags':name==='chat'?'/api/status':'/health'),{cache:'no-store',signal:AbortSignal.timeout(1800)});
     if(name==='Ollama'&&res.ok){
       const data=await res.json();
       installed=data.models?.some((item:{name:string})=>item.name===model||item.name===model+':latest')===true;
     }
     return [name,{connected:res.ok}] as const;
   }catch{return [name,{connected:false}] as const}
 }));
 const map=Object.fromEntries(entries);
 const active=map.chat.connected?{name:'chat-service',model:''}:installed?{name:'ollama',model}:{name:'offline',model:''};
 return NextResponse.json({status:'ok',backend:{active},services:map});
}
