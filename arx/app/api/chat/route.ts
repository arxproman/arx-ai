import {chat,type ChatMessage} from '@/lib/providers';
import {NextResponse} from 'next/server';
export async function POST(req:Request){
 const origin=req.headers.get('origin');
 if(!origin||!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)||new URL(origin).host!==req.headers.get('host')||req.headers.get('content-type')?.split(';')[0].trim()!=='application/json')
   return NextResponse.json({text:'درخواست غیرمجاز است'},{status:403});
 const message=(await req.json().catch(()=>null))?.message;
 if(typeof message!=='string'||!message.trim()||message.length>20000)return NextResponse.json({text:'پیام نامعتبر است'},{status:400});
 const messages:ChatMessage[]=[{role:'system',content:'You are ARX, the ARX AI assistant. Reply in the language of the user. Never claim an action was performed without evidence.'},{role:'user',content:message}];
 const {answer,attempts}=await chat(messages,undefined,req.signal);
 if(answer)return NextResponse.json({text:answer.text,backend:answer.provider.name});
 try{
  const r=await fetch((process.env.ARX_CHAT_SERVICE_URL||'http://127.0.0.1:17771')+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message}),signal:AbortSignal.timeout(25000)});
  const data=await r.json(),text=data.text;
  if(r.ok&&data.type==='confirm'&&data.id&&data.question)return NextResponse.json({...data,text:data.question,backend:'ARX'});
  if(r.ok&&text&&data.type!=='error')return NextResponse.json({...data,text,backend:'ARX'});
 }catch{/* the local engine is optional */}
 return NextResponse.json({text:attempts.length?'هیچ مدلی پاسخ نداد. '+attempts.map(a=>a.provider+': '+a.error).join('، '):'هنوز مدلی وصل نیست. از تنظیمات، یک مدل محلی یا API را روشن کنید.'},{status:503});
}
