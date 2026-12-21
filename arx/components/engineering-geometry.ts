export type BoardMode = 'mechanical' | 'electronics' | 'systems';
export type Kind = 'line' | 'rect' | 'circle' | 'measure' | 'label' | 'resistor' | 'capacitor' | 'cell' | 'led' | 'ground' | 'wire' | 'pad' | 'block' | 'link';
export type Tool = 'select' | 'pan' | Kind;
export type XY = { x: number; y: number };
export type Pin = { id: string; side: 'left' | 'right' | 'top' | 'bottom' | 'center' };
export type Piece = XY & {
  id: string; kind: Kind; w: number; h: number; label: string;
  a?: Pin; b?: Pin; dim?: boolean;
};
export type Sheet = Piece[];
export const W = 240, H = 160;
export const modes: Record<BoardMode, string> = { mechanical: 'مکانیک', electronics: 'الکترونیک', systems: 'معماری سیستم' };
export const names: Record<Tool,string> = {
  select: 'انتخاب و جابه‌جایی', pan: 'حرکت صفحه', line: 'خط', rect: 'مستطیل', circle: 'دایره',
  measure: 'اندازه‌گذاری', label: 'متن', wire: 'سیم و مسیر', resistor: 'مقاومت', capacitor: 'خازن',
  cell: 'باتری', led: 'LED', ground: 'زمین', pad: 'پد برد', block: 'بلوک', link: 'اتصال جهت‌دار',
};
export const toolset: Record<BoardMode, Kind[]> = {
  mechanical: ['line','rect','circle','measure','label'],
  electronics: ['resistor','capacitor','cell','led','ground','wire','pad','rect','measure','label'],
  systems: ['block','link','line','rect','label'],
};
export const snap = (value: number, grid: number) => round(grid ? Math.round(value / grid) * grid : value);
export const round = (n: number) => Math.round(n * 1000) / 1000;
export const bounded = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export const isSegment = (kind: Tool) => ['line','measure','link','wire'].includes(kind);
export const isCircle = (kind: Tool) => kind === 'circle' || kind === 'pad';
export const isConnector = (kind: Tool) => kind === 'wire' || kind === 'link';
export const isComponent = (kind: Tool) => ['resistor','capacitor','cell','led','ground'].includes(kind);
export function createPiece(kind: Kind, id: string, p: XY, number: number): Piece {
  const values: Partial<Record<Kind, [number, number, string]>> = {
    resistor: [30, 8, 'R' + number + ' · 1kΩ'], capacitor: [30, 12, 'C' + number + ' · 100nF'],
    led: [30, 12, 'D' + number], cell: [30, 14, 'B' + number + ' · 5V'],
    ground: [10, 8, ''], pad: [3, 3, ''], block: [44, 18, 'بلوک ' + number], label: [0, 0, 'یادداشت'],
  };
  const [w,h,label] = values[kind] ?? [0,0,''];
  return { kind, id, ...p, w,h,label, dim: kind === 'rect' || kind === 'circle' };
}

export function port(piece: Piece, side: Pin['side']): XY {
  const { x, y, w, h } = piece;
  return { x: round(x + (side === 'left' ? -w/2 : side === 'right' ? w/2 : 0)),
    y: round(y + (side === 'top' ? -h/2 : side === 'bottom' ? h/2 : 0)) };
}
export function ports(piece: Piece): Pin[] {
  const sides: Pin['side'][] = piece.kind === 'pad' ? ['center'] : piece.kind === 'ground' ? ['top'] :
    piece.kind === 'block' ? ['left','right','top','bottom'] : isComponent(piece.kind) ? ['left','right'] : [];
  return sides.map(side => ({ id: piece.id, side }));
}
export function nearestPin(sheet: Sheet, point: XY, limit: number): Pin | undefined {
  let nearest: Pin | undefined, min = limit;
  for (const piece of sheet) for (const pin of ports(piece)) {
    const p = port(piece, pin.side), d = Math.hypot(p.x-point.x,p.y-point.y);
    if (d <= min) { min = d; nearest = pin; }
  }
  return nearest;
}
export function resolved(piece: Piece, sheet: Sheet): Piece {
  if (!piece.a && !piece.b) return piece;
  const resolve = (pin?: Pin) => {
    const owner = pin && sheet.find(item => item.id === pin.id);
    return owner && pin ? port(owner,pin.side) : undefined;
  };
  const a = resolve(piece.a) ?? piece, b = resolve(piece.b) ?? { x: piece.x+piece.w, y: piece.y+piece.h };
  return { ...piece, x: a.x, y: a.y, w: round(b.x-a.x), h: round(b.y-a.y) };
}
export function fit(piece: Piece): Piece {
  const segment = isSegment(piece.kind);
  const w = segment ? bounded(piece.w,-W,W) : bounded(piece.w,0,isCircle(piece.kind) ? H : W);
  const h = segment ? bounded(piece.h,-H,H) : isCircle(piece.kind) ? w : bounded(piece.h,0,H);
  return { ...piece, w, h,
    x: round(bounded(piece.x, segment ? Math.max(0,-w) : w/2, W-(segment ? Math.max(0,w) : w/2))),
    y: round(bounded(piece.y, segment ? Math.max(0,-h) : h/2, H-(segment ? Math.max(0,h) : h/2))),
  };
}
export function draft(piece: Piece, end: XY, sheet: Sheet, magnetic: number): Piece {
  const dx = round(end.x-piece.x), dy = round(end.y-piece.y);
  if (piece.kind === 'circle') {
    const diameter = round(2*Math.min(Math.hypot(dx,dy),piece.x,piece.y,W-piece.x,H-piece.y));
    return { ...piece, w: diameter, h: diameter };
  }
  if (piece.kind === 'rect') return { ...piece, x: round(piece.x+dx/2), y: round(piece.y+dy/2), w: Math.abs(dx), h: Math.abs(dy) };
  return { ...piece, w: dx, h: dy, b: isConnector(piece.kind) ? nearestPin(sheet,end,magnetic) : undefined };
}

const item = (id: string, kind: Kind, x: number, y: number, w: number, h: number, label = '', dim = false): Piece =>
  ({ id,kind,x,y,w,h,label,dim });
const link = (id: string, a: string, b: string, sideA: Pin['side']='right', sideB: Pin['side']='left', kind: Kind='link'): Piece =>
  ({ ...item(id,kind,0,0,0,0), a: {id:a,side:sideA}, b: {id:b,side:sideB} });

export const templates: Record<BoardMode, { title:string; create:()=>Sheet }[]> = {
  mechanical: [
    { title: 'صفحهٔ نصب', create: () => [
      item('plate','rect',120,80,150,90,'',true),
      item('center','circle',120,80,44,44,'',true),
      ...[[60,50],[180,50],[60,110],[180,110]].map(([x,y],i) => item('hole'+i,'circle',x,y,10,10,'',!i)),
      item('cut1','rect',80,80,12,30),item('cut2','rect',160,80,12,30),
      item('pitch','measure',60,50,120,0),
    ] },
    { title: 'فلنج شش‌پیچ', create: () => [
      item('rim','circle',120,80,116,116,'',true), item('bore','circle',120,80,40,40,'',true),
      ...Array.from({ length: 6 },(_,i) => item('bolt'+i,'circle',round(120+44*Math.cos(i*Math.PI/3)), round(80+44*Math.sin(i*Math.PI/3)),9,9,'',i===4)),
    ] },
  ],
  electronics: [
    { title: 'مدار LED', create: () => [
      item('source','cell',65,72,30,14,'B1 · 5V'),item('r','resistor',120,72,30,8,'R1 · 330Ω'),
      item('diode','led',175,72,30,12,'D1 · LED'),item('gnd','ground',120,110,10,8),
      link('w1','source','r','right','left','wire'),link('w2','r','diode','right','left','wire'),
      { ...item('w3','wire',50,72,0,34), a:{id:'source',side:'left'}, b:{id:'gnd',side:'top'} },
      { ...item('w4','wire',190,72,0,34), a:{id:'diode',side:'right'}, b:{id:'gnd',side:'top'} },
    ] },
    { title: 'چیدمان PCB', create: () => [
      item('pcb','rect',120,80,120,75,'',true),
      ...[[66,48.5],[174,48.5],[66,111.5],[174,111.5]].map(([x,y],i)=>item('mount'+i,'circle',x,y,3.2,3.2)),
      ...Array.from({length:8},(_,i) => item('p'+i,'pad',i<4?85:155,64+(i%4)*10.16,4,4)),
      ...Array.from({length:4},(_,i)=>link('t'+i,'p'+i,'p'+(i+4),'center','center','wire')),
      item('j1','label',85,55,0,0,'J1'),item('j2','label',155,55,0,0,'J2'),
    ] },
  ],
  systems: [
    { title: 'پردازش تصویر', create: () => [
      item('cam','block',44,80,44,20,'دوربین'),item('vision','block',120,80,44,20,'پردازش تصویر'),
      item('ui','block',196,54,44,20,'نمایش زنده'),item('data','block',196,106,44,20,'ثبت داده'),
      link('a','cam','vision'), link('b','vision','ui'), link('c','vision','data'),
    ] },
    { title: 'حلقهٔ کنترل', create: () => [
      item('sensor','block',44,80,44,20,'حسگر'),item('ctl','block',120,80,44,20,'کنترل‌کننده'),
      item('motor','block',196,80,44,20,'محرک'),item('feedback','block',120,122,44,20,'بازخورد'),
      link('a','sensor','ctl'),link('b','ctl','motor'),link('c','motor','feedback','bottom','right'),link('d','feedback','sensor','left','bottom'),
    ] },
  ],
};

export type Projects = Record<BoardMode, Sheet>;
export const makeProjects = (): Projects => ({
  mechanical: templates.mechanical[0].create(), electronics: templates.electronics[0].create(),
  systems: templates.systems[0].create(),
});
export function validSheet(value: unknown): value is Sheet {
  return Array.isArray(value) && value.length <= 1000 && value.every(p =>
    !!p && typeof p.id === 'string' && typeof p.label === 'string' && p.label.length <= 100 &&
    Object.values(toolset).flat().includes(p.kind) &&
    [p.x,p.y,p.w,p.h].every(n => Number.isFinite(n) && Math.abs(n) <= W) &&
    [p.a,p.b].every(pin => !pin || typeof pin.id === 'string' && ['left','right','top','bottom','center'].includes(pin.side))
  ) && new Set(value.map(p=>p.id)).size === value.length;
}
