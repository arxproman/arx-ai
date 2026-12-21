import type { NextApiRequest, NextApiResponse } from 'next';
const loopback = (address?: string) => ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address || '');
const labPort=process.env.ARX_LAB_PORT||'17771';
const labBase='http://127.0.0.1:'+(/^\d{1,5}$/.test(labPort)?labPort:'17771')+'/api/';

function local(req: NextApiRequest) {
  const { host, origin, forwarded } = req.headers;
  if (!loopback(req.socket.remoteAddress) || !host || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host)) return false;
  if (forwarded || req.headers['x-arx-tools'] !== '1') return false;
  for (const header of ['x-forwarded-for','x-real-ip']) {
    const value = req.headers[header];
    if (value && String(value).split(',').some(address => !loopback(address.trim()))) return false;
  }
  if (req.headers['x-forwarded-host'] && req.headers['x-forwarded-host'] !== host) return false;
  if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return false;
  if (req.method === 'POST' && (!origin || !req.headers['content-type']?.startsWith('application/json'))) return false;
  return !origin || origin === 'http://' + host || origin === 'https://' + host;
}
export const config={api:{bodyParser:{sizeLimit:'64kb'}}}
async function bridge(path:string,body?:unknown){
 const base=path==='omega'||path.startsWith('trading/')?labBase:'http://127.0.0.1:17771/api/'
 const r=await fetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-ARX-Tools':'1'},body:JSON.stringify(body),signal:AbortSignal.timeout(90000)})
 if(!r.ok)throw Error()
 return r.json()
}
export default async function handler(req:NextApiRequest,res:NextApiResponse){
 res.setHeader('Cache-Control','no-store')
 if(!local(req))return res.status(403).end()
 try{
 if(req.method==='GET'){
 const [tools,status]=await Promise.all([bridge('tools'),bridge('mcp/status')])
 return res.json({tools,servers:status.servers})
 }
 if(req.method!=='POST')return res.status(405).end()
 const {action,name,args,approved,message,id,yes,values,coin,days,fast,slow,fee_bps,slippage_bps,window,side,qty,price,symbol,note,horizon,country,iptvCategory,iptvQuery}=req.body||{}
 if(action==='omega'&&typeof message==='string'&&message.trim()&&message.length<=2000)return res.json(await bridge('omega',{message}))
 if(action==='market')return res.json(await bridge('market/overview'))
 if(action==='science'){
   if(typeof name!=='string'||!args||typeof args!=='object'||Array.isArray(args)||
     Object.values(args).some(v=>typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1e12))
     return res.status(400).json({error:'عدد نامعتبر'})
   const r=await fetch(labBase+'science/run',{method:'POST',
     headers:{'Content-Type':'application/json'},body:JSON.stringify({tool:name,args}),redirect:'error',signal:AbortSignal.timeout(6000)})
   return res.status(r.status).json(await r.json())
 }
 if(action==='analysis'&&typeof coin==='string')return res.json(await bridge('trading/analysis',{coin,days}))
 if(action==='prediction'&&typeof coin==='string')return res.json(await bridge('trading/prediction',{coin,days}))
 if(action==='strategies'&&(coin==='bitcoin'||coin==='ethereum'))return res.json(await bridge('trading/strategies',{coin}))
 if(action==='benchmark'&&typeof coin==='string')return res.json(await bridge('trading/benchmark',{coin,days,horizon}))
 if(action==='iptv'&&((typeof country==='string'&&country)||(typeof iptvCategory==='string'&&iptvCategory)))
 return res.json(await bridge('iptv/list',{country:country||undefined,category:iptvCategory||undefined}))
 if(action==='iptvplay'&&typeof iptvQuery==='string'&&iptvQuery.trim())
 return res.json(await bridge('iptv/play',{query:iptvQuery,country:typeof country==='string'&&country?country:undefined}))
 if(action==='backtest'&&((Array.isArray(values)&&values.length)||(typeof coin==='string')))
 return res.json(await bridge('trading/backtest',{values,coin,days,fast,slow,fee_bps,slippage_bps}))
 if(action==='indicators'&&Array.isArray(values)&&values.length)
 return res.json(await bridge('trading/indicators',{values,window}))
 if(action==='paper'&&approved===true&&['buy','sell'].includes(side)&&qty>0&&price>0)
 return res.json(await bridge('trading/paper',{approved,side,qty,price,symbol,note}))
 if(action==='connect'){
 const {servers}=await bridge('mcp/status')
 const names=servers.filter((s:{connected:boolean})=>!s.connected).map((s:{name:string})=>s.name)
 if(names.length)await bridge('mcp/connect',{names})
 return res.json({text:'وضعیت اتصال به‌روز شد'})
 }
 if(action==='run'&&approved===true&&typeof name==='string'&&args&&typeof args==='object'&&!Array.isArray(args))
 return res.json(await bridge('desk/run',{name,args,approved}))
 if(action==='chat'&&typeof message==='string'&&message.trim())return res.json(await bridge('chat',{message}))
 if(action==='confirm'&&typeof id==='string'&&typeof yes==='boolean')return res.json(await bridge('confirm',{id,yes}))
 return res.status(400).json({error:'ورودی نامعتبر'})
 }catch{return res.status(503).json({error:'سرویس ARX داخلی پاسخ نداد'})}
}
