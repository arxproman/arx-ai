export const metrics={
 pulse:['نبض','bpm'],spo2:['اشباع اکسیژن','%'],temperature:['دمای بدن','°C'],
 systolic:['فشار سیستولیک','mmHg'],diastolic:['فشار دیاستولیک','mmHg'],respiration:['تعداد تنفس','/min']
} as const;
export type Metric=keyof typeof metrics;
export type Reading={time:string;source:string;metric:Metric;value:number};
export function parseReadings(input:unknown):Reading[]{
 if(!Array.isArray(input)||!input.length||input.length>1000)throw Error('۱ تا ۱۰۰۰ رکورد لازم است.');
 return input.map((r,i)=>{
  if(!r||typeof r.metric!=='string'||!Object.hasOwn(metrics,r.metric)||
    typeof r.value!=='number'||!Number.isFinite(r.value)||r.value<0||r.value>100000||
    (r.metric==='spo2'&&r.value>100)||typeof r.source!=='string'||!r.source.trim()||r.source.length>80||
    typeof r.time!=='string'||!/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(r.time)||!Number.isFinite(Date.parse(r.time)))
    throw Error('رکورد نامعتبر در ردیف '+(i+1));
  return {time:new Date(r.time).toISOString(),metric:r.metric,value:r.value,source:r.source.trim()};
 });
}
export function summarize(rows:Reading[],metric:Metric){
 const sorted=rows.filter(r=>r.metric===metric).sort((a,b)=>a.time.localeCompare(b.time));
 if(!sorted.length)return null;
 const values=sorted.map(r=>r.value);
 const last=values[values.length-1];
 return {sorted,last,delta:values.length>1?last-values[values.length-2]:null,
  mean:values.reduce((sum,n)=>sum+n/values.length,0),min:Math.min(...values),max:Math.max(...values)};
}
