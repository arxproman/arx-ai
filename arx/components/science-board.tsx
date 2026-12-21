'use client';
import {useState,useRef} from 'react';
import s from './lab.module.css';

const symbols='H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(' ');
function position(z:number){
 const row=[2,10,18,36,54,86,118].findIndex(n=>z<=n)+1;
 const i=z-[0,0,2,10,18,36,54,86][row];
 if(row>=6&&i>=4&&i<=17)return {gridRow:row+2,gridColumn:i};
 return {gridRow:row,gridColumn:z===2?18:row<=3&&i>2?i+10:i>17&&row>=6?i-14:i};
}
type Spec=[string,string,string,Record<string,number>];
const groups:Spec[][]=[
 [['element_lookup','جدول تناوبی','عدد اتمی · آرایش تقریبی آفباو',{z:26}],
 ['ideal_gas','گاز ایده‌آل','P = nRT / V',{n_mol:1,T_K:300,V_m3:0.025}],
 ['radioactive_decay','نیمه‌عمر','N = N₀ × 2⁻⁽ᵗ/ᵀ⁾',{n0:100,half_life_s:10,t_s:20}]],
 [['projectile','پرتابه','پرتاب در خلأ روی زمین هم‌سطح',{v0:20,angle_deg:45,g:9.80665}],
 ['kinematics','حرکت با شتاب ثابت','v = u + at',{u:2,a:3,t:4}],
 ['bohr_energy','مدل بور','اتم تک‌الکترونی',{z:1,n:1}],
 ['de_broglie','طول موج دوبروی','λ = h / mv',{mass_kg:9.109e-31,velocity:1000000}],
 ['uncertainty','عدم قطعیت','Δx Δp ≥ ℏ/2',{dx_nm:1}],
 ['binding_energy','انرژی بستگی','E = Δmc²',{mass_defect_u:0.0304}]],
 [['solve_quadratic','معادله درجه دو','ax² + bx + c = 0',{a:1,b:-5,c:6}],
 ['prime_factor','تجزیه به عوامل اول','n ≥ 2',{n:360}],
 ['gcd_lcm','ب.م.م و ک.م.م','دو عدد صحیح مثبت',{a:24,b:36}]]
];
const labels:Record<string,string>={z:'عدد اتمی',n_mol:'مقدار (mol)',T_K:'دما (K)',V_m3:'حجم (m³)',n0:'مقدار اولیه',half_life_s:'نیمه‌عمر (s)',t_s:'زمان (s)',v0:'سرعت (m/s)',angle_deg:'زاویه (°)',g:'گرانش (m/s²)',u:'سرعت اولیه (m/s)',a:'a',t:'زمان (s)',mass_kg:'جرم (kg)',velocity:'سرعت (m/s)',dx_nm:'مکان (nm)',mass_defect_u:'نقص جرم (u)',range_m:'برد (m)',max_height_m:'ارتفاع (m)',flight_s:'زمان پرواز (s)',roots:'ریشه‌ها',P_Pa:'فشار (Pa)',electron_configuration_aufbau:'آرایش الکترونی تقریبی',factors:'عوامل اول',discriminant:'ممیّز'};
export default function ScienceBoard({subject,select}:{subject:number;select:(n:number)=>void}){
 return <section className={s.lab} dir="rtl"><h2>آزمایشگاه علوم</h2>
 <div className={s.row}>{['شیمی','فیزیک','ریاضی'].map((title,i)=><button key={title} aria-pressed={subject===i} onClick={()=>select(i)}>{title}</button>)}</div>
 <Tools key={subject} specs={groups[subject]}/></section>
}
function Tools({specs}:{specs:Spec[]}){
 const [index,set]=useState(0);
 return <><div className={s.panel}><div className={s.row}>{specs.map(([name,title],i)=><button key={name} aria-pressed={index===i} onClick={()=>set(i)}>{title}</button>)}</div></div>
 <Calculator key={index} spec={specs[index]}/></>
}
function Calculator({spec:[name,title,formula,initial]}:{spec:Spec}){
 const [args,set]=useState<Record<string,string>>(Object.fromEntries(Object.entries(initial).map(([k,v])=>[k,String(v)])));
 const [result,show]=useState<Record<string,unknown>>({});
 const serial=useRef(0);
 async function run(values:Record<string,string>){
  const id=++serial.current;
  const nums=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,Number(v)]));
  if(Object.entries(nums).some(([k,v])=>!values[k].trim()||!Number.isFinite(v)||Math.abs(v)>1e12||
    (['z','n'].includes(k)||name==='gcd_lcm')&&(!Number.isInteger(v)||v<1)||
    k==='z'&&v>118||k==='angle_deg'&&(v<=0||v>90)||
    ['g','T_K','V_m3','n_mol','v0','half_life_s','dx_nm','mass_kg','velocity','mass_defect_u'].includes(k)&&v<=0||
    ['t','t_s','n0'].includes(k)&&v<0)){
    show({error:'عدد یا دامنهٔ ورودی معتبر نیست.'});return;
  }
  show({});try{
   const response=await fetch('/api/desk',{method:'POST',headers:{'Content-Type':'application/json','X-ARX-Tools':'1'},body:JSON.stringify({action:'science',name,args:nums})});
   const data=await response.json();
   if(id===serial.current)show(response.ok?data:{error:data.error||'خطای محاسبه'});
  }catch{if(id===serial.current)show({error:'اتصال به موتور محاسبات برقرار نشد.'})}
 }
 return <form className={s.panel} onSubmit={e=>{e.preventDefault();void run(args)}}>
 <h3>{title}</h3><p dir="auto">{formula}</p>
 {name==='element_lookup'&&<div className={s.elements} dir="ltr">{symbols.map((symbol,i)=><button type="button" style={position(i+1)} key={symbol} aria-pressed={+args.z===i+1} onClick={()=>{const v={z:String(i+1)};set(v);void run(v)}}><small>{i+1}</small>{symbol}</button>)}</div>}
 <div className={s.grid}>{Object.keys(initial).map(key=><label key={key}>{name==='kinematics'&&key==='a'?'شتاب (m/s²)':labels[key]||key}
 <input type="number" step="any" required value={args[key]} onChange={e=>{serial.current++;show({});set({...args,[key]:e.target.value})}}/></label>)}</div>
 <button type="submit">محاسبه</button>
 <div aria-live="polite" className={s.grid}>{Object.entries(result).map(([key,v])=><div key={key} className={s.panel}>{labels[key]||key}
 <output dir="ltr" role={key==='error'?'alert':undefined}>{typeof v==='object'?JSON.stringify(v):String(v)}</output></div>)}</div>
 </form>
}
