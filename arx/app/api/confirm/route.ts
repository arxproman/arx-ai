import { NextResponse } from 'next/server';
import { fromArxPage } from '@/lib/guard';
export async function POST(request:Request) {
 if(!fromArxPage(request)||!request.headers.get('content-type')?.startsWith('application/json'))
   return NextResponse.json({text:'درخواست غیرمجاز است'},{status:403});
 const payload=await request.json().catch(()=>null);
 if(typeof payload?.id!=='string'||!payload.id.trim()||payload.id.length>200||typeof payload.yes!=='boolean')
   return NextResponse.json({text:'درخواست نامعتبر است'},{status:400});
 try{
   const response=await fetch((process.env.ARX_CHAT_SERVICE_URL||'http://127.0.0.1:17771')+'/api/confirm',{
     method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:payload.id,yes:payload.yes}),signal:AbortSignal.timeout(10000),redirect:'error'
   });
   if(response.ok){
     const data=await response.json();
     if(typeof data.text==='string')return NextResponse.json({text:data.text},{status:data.type==='error'?409:200});
   }
 }catch{}
 return NextResponse.json({text:'پاسخی از سرویس تأیید دریافت نشد. وضعیت اجرا نامشخص است.'},{status:503});
}
