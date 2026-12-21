import {distance,type Point} from './air-tracking';
type Field=HTMLInputElement|HTMLTextAreaElement;
const isField=(el:Element|null):el is Field=>el instanceof HTMLTextAreaElement||
 (el instanceof HTMLInputElement&&['text','search','url','tel'].includes(el.type));
const controls='button,input,textarea,select,[role="button"],[data-air-text]';
const allowed=(el:Element)=>!el.closest('[data-air-manual],:disabled,[inert],a,input[type=file],input[type=password]');
export function hit(p:Point,snap:number){
 const at=document.elementFromPoint(p.x,p.y);
 const target=at?.closest(controls);
 if(target)return allowed(target)?target:null;
 if(!at||!allowed(at))return null;
 if(snap>0){
   let best:Element|null=null,score=snap;
   for(const el of Array.from(document.querySelectorAll('button:not(:disabled),input[type=checkbox]'))){
     if(!allowed(el))continue;
     const r=el.getBoundingClientRect();
     if(!r.width||!r.height)continue;
     const x=r.left+r.width/2,y=r.top+r.height/2;
     const d=Math.hypot(Math.max(0,Math.abs(x-p.x)-r.width/2),Math.max(0,Math.abs(y-p.y)-r.height/2));
     if(d<score&&el.contains(document.elementFromPoint(x,y))){best=el;score=d}
   }
   if(best)return best;
 }
 return at.closest('[data-air-surface],canvas')?at:null;
}
function pointer(target:Element,type:string,p:Point,kind:'left'|'right'='left'){
 const button=type==='pointermove'?-1:kind==='right'?2:0;
 const buttons=type==='pointerdown'||type==='pointermove'?(kind==='right'?2:1):0;
 target.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,clientX:p.x,clientY:p.y,
  pointerId:70001,pointerType:'pen',isPrimary:true,button,buttons}));
 if(type==='pointerdown'&&kind==='right'){
   // Native context menu for right click so browser/app menus open.
   target.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:p.x,clientY:p.y,button:2,buttons:2}));
 }
}
function caret(p:Point){
 const doc=document as Document&{caretPositionFromPoint?:(x:number,y:number)=>{offsetNode:Node;offset:number}|null};
 const pos=doc.caretPositionFromPoint?.(p.x,p.y);
 if(pos)return {node:pos.offsetNode,offset:pos.offset};
 const r=document.caretRangeFromPoint?.(p.x,p.y);
 return r?{node:r.startContainer,offset:r.startOffset}:null;
}
export class AirActions{
 private drag?:{target:Element;surface:Element;origin:Point;anchor:ReturnType<typeof caret>};
 private field:Field|null=null;
 private text='';
 private scrollBox:Element|null=null;
 private highlighted:Element|null=null;
 constructor(private message:(s:string)=>void){}
 get held(){return !!this.drag}
 // One-shot click used by air gestures. Left = primary activate, right =
 // context menu. Works on controls (.native click / contextmenu) and canvas.
 click(el:Element|null,p:Point,kind:'left'|'right'='left'){
   if(!el||!allowed(el))return;
   if(kind==='right'){
     if(el.matches(controls)&&el instanceof HTMLElement){
       el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:p.x,clientY:p.y,button:2,buttons:2}));
     }else pointer(el,'pointerdown',p,'right'),pointer(el,'pointerup',p,'right');
     return;
   }
   if(el.matches(controls)&&el instanceof HTMLElement)el.click();
   else pointer(el,'pointerdown',p),pointer(el,'pointerup',p);
 }
 hover(el:Element|null,p:Point){
   if(el!==this.highlighted){
     this.highlighted?.removeAttribute('data-air-focus');
     this.highlighted=el?.closest(controls)??null;
     this.highlighted?.setAttribute('data-air-focus','');
   }
   const under=document.elementFromPoint(p.x,p.y);
   if(under&&!under.closest('[data-air-dock]')){
     let parent:Element|null=under;
     while(parent&&parent!==document.body){
       if(parent.scrollHeight>parent.clientHeight+3&&/(auto|scroll)/.test(getComputedStyle(parent).overflowY)){this.scrollBox=parent;break}
       parent=parent.parentElement;
     }
   }
 }
 press(el:Element|null,p:Point){
   if(!el||!allowed(el)||this.held)return;
   const surface=el.closest('[data-air-surface],canvas')||el;
   const anchor=el.matches('[data-air-text]')?caret(p):null;
   this.drag={target:el,surface,origin:p,anchor};
   if(isField(el)){this.field=el;el.focus();el.setSelectionRange(el.value.length,el.value.length)}
   else if(!el.matches(controls))pointer(el,'pointerdown',p);
 }
 move(p:Point){
   const d=this.drag;if(!d)return;
   if(!d.surface.isConnected){this.cancel();return}
   if(d.anchor){
     const end=caret(p);
     if(end&&d.target.contains(end.node)&&d.target.contains(d.anchor.node))
       getSelection()?.setBaseAndExtent(d.anchor.node,d.anchor.offset,end.node,end.offset);
   }else if(!d.target.matches(controls))pointer(d.surface,'pointermove',p);
 }
 release(p:Point){
   const d=this.drag;this.drag=undefined;
   if(!d)return;
   if(!d.target.matches(controls)){pointer(d.surface,'pointerup',p);return}
   if(!d.target.isConnected||!allowed(d.target))return;
   if(d.target.matches('[data-air-text]')){
     if(distance(p,d.origin)<10){const r=document.createRange();r.selectNodeContents(d.target);const s=getSelection();s?.removeAllRanges();s?.addRange(r)}
     return;
   }
   if(distance(p,d.origin)>30&&hit(p,0)!==d.target)return;
   if(d.target instanceof HTMLSelectElement){
     const el=d.target;
     for(let i=1;i<=el.options.length;i++){
       const j=(el.selectedIndex+i)%el.options.length;
       if(!el.options[j].disabled){el.selectedIndex=j;el.dispatchEvent(new Event('change',{bubbles:true}));break}
     }
   }else if(d.target instanceof HTMLElement&&!isField(d.target))d.target.click();
 }
 cancel(){
   const d=this.drag;this.drag=undefined;
   if(d&&!d.target.matches(controls))pointer(d.surface,'pointercancel',d.origin);
   this.highlighted?.removeAttribute('data-air-focus');this.highlighted=null;
 }
 edit(action:'select'|'copy'|'paste'|'up'|'down'){
   if(action==='up'||action==='down'){
     if(this.scrollBox?.isConnected)this.scrollBox.scrollBy({top:action==='up'?-230:230,behavior:'smooth'});
     else this.message('اول روی فهرست مکث کن');
     return;
   }
   const active=document.activeElement;
   const field=isField(active)?active:this.field?.isConnected?this.field:null;
   if(action==='copy'){
     const selection=getSelection()?.toString()||field?.value.slice(field.selectionStart??0,field.selectionEnd??0);
     if(!selection){this.message('ابتدا متن را انتخاب کن');return}
     this.text=selection;this.message('در حافظهٔ ARX کپی شد');return;
   }
   if(!field||field.disabled||field.readOnly){this.message('ابتدا کادر متن را انتخاب کن');return}
   field.focus();
   if(action==='select'){field.select();return}
   if(!this.text){this.message('حافظهٔ ARX خالی است');return}
   const start=field.selectionStart??field.value.length,end=field.selectionEnd??start;
   const value=field.value.slice(0,start)+this.text+field.value.slice(end);
   if(field.maxLength>=0&&value.length>field.maxLength){this.message('متن بیش از ظرفیت کادر است');return}
   const proto=field instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLTextAreaElement.prototype;
   Object.getOwnPropertyDescriptor(proto,'value')?.set?.call(field,value);
   field.setSelectionRange(start+this.text.length,start+this.text.length);
   field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertFromPaste',data:this.text}));
   this.message('متن درج شد');
 }
}
