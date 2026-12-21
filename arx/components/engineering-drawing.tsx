import type { Piece, Sheet, Tool, XY } from './engineering-geometry';
import { H, W, isCircle, isComponent, isConnector, isSegment, port, ports, resolved, round } from './engineering-geometry';

const mint = '#66ead2', blue = '#b7e5ff', amber = '#ffd394', faded = '#699ab9';
const fmt = (n: number) => String(round(n));
const textProps = { fontSize: 3.65, stroke: 'none', fill: blue, textAnchor: 'middle' as const };
function Dim({ x, y, length, angle = 0, label }: { x: number; y: number; length: number; angle?:number; label?:string }) {
  const value = label || fmt(length);
  return <g transform={`translate(${x} ${y}) rotate(${angle})`} stroke={amber} strokeWidth={0.28} pointerEvents="none">
    <path d={`M0 0H${length} M-1 1L1 -1 M${length-1} 1l2 -2`}/>
    <g transform={`translate(${length/2} -2.6)`}>
      <rect x={-value.length*1.25-1} y="-2.5" width={value.length*2.5+2} height="5" rx="1" fill="#102336" stroke="none"/>
      <text {...textProps} fill={amber} y="1.25">{value}</text>
    </g>
  </g>;
}

function PartDimensions({ p }: { p: Piece }) {
  if (p.kind === 'circle' || p.kind === 'pad') {
    const radius = p.w / 2, flip = p.x + radius + 24 > W ? -1 : 1;
    const dy = p.y - radius - 7 < 0 ? 1 : -1;
    return <g stroke={amber} strokeWidth=".25" pointerEvents="none">
      <path d={`M${flip*radius*.707} ${dy*radius*.707} l${flip*6} ${dy*6} h${flip*15}`}/>
      <text {...textProps} x={flip*(radius*.707+13.5)} y={dy*(radius*.707+6)-1.5} fill={amber}>Ø{fmt(p.w)}</text>
    </g>;
  }
  if (p.kind === 'rect' || p.kind === 'block') {
    const bottom = p.y+p.h/2+10 <= H ? p.h/2+8 : p.h/2-4;
    const right = p.x+p.w/2+12 <= W ? p.w/2+8 : p.w/2-5;
    return <g stroke={amber} strokeWidth=".22" pointerEvents="none">
      <path d={`M${-p.w/2} ${p.h/2}V${bottom+1} M${p.w/2} ${p.h/2}V${bottom+1} M${p.w/2} ${-p.h/2}H${right+1} M${p.w/2} ${p.h/2}H${right+1}`}/>
      <Dim x={-p.w/2} y={bottom} length={p.w}/>
      <Dim x={right} y={p.h/2} angle={-90} length={p.h}/>
    </g>;
  }
  if (isSegment(p.kind)) {
    const back = p.w < 0;
    return <Dim x={back ? p.w:0} y={back ? p.h:0} angle={Math.atan2(back?-p.h:p.h,back?-p.w:p.w)*180/Math.PI} length={Math.hypot(p.w,p.h)}/>;
  }
  return null;
}
function SymbolPaths({ kind }: { kind: Piece['kind'] }) {
  switch (kind) {
    case 'resistor': return <path d="M-15 0H-9l1.5 -3 3 6 3 -6 3 6 3 -6 3 6 1.5 -3H15"/>;
    case 'capacitor': return <path d="M-15 0H-2M-2 -6V6M2 -6V6M2 0H15"/>;
    case 'cell': return <g><path d="M-15 0H-3M-3 -3.5V3.5M3 -6V6M3 0H15M6 -5H10M8 -7V-3M-10 -5H-6"/></g>;
    case 'ground': return <path d="M0 -4V0M-5 0H5M-3 2H3M-1 4H1"/>;
    case 'led': return <g>
      <path d="M-15 0H-4M-4 -4.5L4 0L-4 4.5ZM4 -4.5V4.5M4 0H15"/>
      <path d="M1 -5l4 -4m-2 0h2v2M5 -4l4 -4m-2 0h2v2" stroke={amber} strokeWidth=".55"/>
    </g>;
    default: return null;
  }
}

function edgePath(p: Piece) {
  const {w,h} = p;
  if (p.kind === 'wire') return p.b?.side === 'top' || p.b?.side === 'bottom'
    ? `M0 0V${h}H${w}` : `M0 0H${w}V${h}`;
  if (p.kind === 'link') {
    if (p.a?.side === 'bottom' || p.a?.side === 'top') return `M0 0V${h}H${w}`;
    if (p.b?.side === 'bottom' || p.b?.side === 'top') return `M0 0H${w}V${h}`;
    return `M0 0 H${w/2}V${h}H${w}`;
  }
  return `M0 0L${w} ${h}`;
}

export function SymbolView({ p, selected, editing, dims }: { p: Piece; selected:boolean; editing: Tool; dims:boolean }) {
  const fill = selected ? amber : isComponent(p.kind) || p.kind === 'block' ? mint : blue;
  const { kind,w,h,label } = p;
  const path = edgePath(p);
  const titleY = isComponent(kind) ? (kind === 'led' ? -12 : -9) : kind === 'label' || kind === 'block' ? 1.4 :
    isSegment(kind) ? h/2-4 : -h/2-3;
  return <g data-piece={p.id} transform={`translate(${p.x} ${p.y})`} stroke={fill} fill="none" strokeWidth=".55" strokeLinejoin="round" strokeLinecap="round">
    {isSegment(kind) && <g>
      {kind !== 'measure' && <path d={path} stroke={kind==='wire'?amber:kind==='link'?mint:blue} strokeWidth={kind==='wire' ? .82 : .55} markerEnd={kind==='link'?'url(#arxConnector)':undefined}/>}
      <path data-editor="" d={path} stroke="transparent" strokeWidth="4" pointerEvents="stroke"/>
    </g>}
    {(kind==='rect'||kind==='block') && <g>
      <rect x={-w/2} y={-h/2} width={w} height={h} rx={kind==='block'?2:0} fill={kind==='block'?'#123444':'none'}/>
      <rect data-editor="" x={-w/2} y={-h/2} width={w} height={h} stroke="transparent" strokeWidth="4" pointerEvents="stroke"/>
    </g>}
    {isCircle(kind) && <g>
      <circle r={w/2} fill={kind==='pad'?amber:'none'}/>
      {kind==='pad' ? <circle r={w*.2} fill="#071624" stroke="none"/> :
        <path d={`M${-w/2-2} 0H${w/2+2} M0 ${-w/2-2}V${w/2+2}`} stroke={faded} strokeWidth=".22" strokeDasharray="3 1 .5 1"/>}
      <circle data-editor="" r={w/2} stroke="transparent" strokeWidth="3" pointerEvents={w<15?'all':'stroke'}/>
    </g>}
    {isComponent(kind) && <g><SymbolPaths kind={kind}/><rect data-editor="" x={-w/2} y={-h/2} width={w} height={h} fill="transparent" stroke="none"/></g>}
    {label && <text {...textProps} x={isSegment(kind)?w/2:0} y={titleY} direction={/[\u0600-\u06ff]/.test(label)?'rtl':'ltr'} fontSize={kind==='block'||kind==='label'?4.3:3.7}
      textLength={kind==='block' && label.length * 2.5 > w-4 ? Math.max(2,w-4) : undefined} lengthAdjust="spacingAndGlyphs"
      fontFamily="Tahoma, Arial, sans-serif" fill={kind==='block'? '#dcfff9':fill}>{label}</text>}
    {(kind==='measure'||(p.dim && dims)) && <PartDimensions p={p}/>}
    {selected && <g data-editor="" pointerEvents="none" stroke={amber} strokeWidth=".45">
      {isSegment(kind) ? <><path d={path} strokeDasharray="1 1"/><circle r="1.3"/><circle cx={w} cy={h} r="1.3"/></> :
        <rect x={-(w||18)/2-2} y={-(h||4)/2-2} width={(w||18)+4} height={(h||4)+4} strokeDasharray="2 1"/>}
    </g>}
    {isConnector(editing) && <g data-editor="" pointerEvents="none">{ports(p).map(pin => {
      const q = port(p,pin.side);
      return <circle key={pin.side} cx={q.x-p.x} cy={q.y-p.y} r="1.4" fill="#122538" stroke={mint} strokeWidth=".6"/>;
    })}</g>}
  </g>;
}

export function Drawing({ sheet, selected, editing, dims, pointer, grid }: {sheet:Sheet; selected:string; editing:Tool; dims:boolean; pointer:XY|null; grid:number}) {
  const step = grid || 5;
  const major = grid === 2.54 ? 12.7 : grid === 5 ? 20 : 10;
  return <>
    <defs>
      <marker id="arxConnector" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill={mint}/></marker>
      <pattern id="arxMinor" width={step} height={step} patternUnits="userSpaceOnUse"><path d={`M${step} 0H0V${step}`} fill="none" stroke="#25506a" strokeOpacity=".52" strokeWidth=".16"/></pattern>
      <pattern id="arxMajor" width={major} height={major} patternUnits="userSpaceOnUse">
        <rect width={major} height={major} fill="url(#arxMinor)"/>
        <path d={`M${major} 0H0V${major}`} fill="none" stroke="#396584" strokeWidth=".32" strokeOpacity=".7"/>
      </pattern>
    </defs>
    <rect width={W} height={H} fill="#0b1e31"/>
    <rect width={W} height={H} fill="url(#arxMajor)" stroke="#4e849e" strokeWidth=".4"/>
    <g fontSize="2.7" fill="#7fa7c0" textAnchor="middle" pointerEvents="none">
      {Array.from({length:11},(_,i)=><text key={i} x={20*(i+1)} y="4.3">{20*(i+1)}</text>)}
      {Array.from({length:7},(_,i)=><text key={i} x="4" y={20*(i+1)+1}>{20*(i+1)}</text>)}
      <text x="231" y="156" fill={mint}>mm</text>
      <path d={`M0 6V0H6 M${W-6} 0h6v6 M0 ${H-6}v6h6 M${W-6} ${H}h6v-6`} fill="none" stroke={mint} strokeWidth=".8"/>
    </g>
    {sheet.map(piece => <SymbolView key={piece.id} p={resolved(piece,sheet)} selected={selected===piece.id} editing={editing} dims={dims}/>)}
    {pointer && editing!=='select' && editing!=='pan' && <g data-editor="" pointerEvents="none" transform={`translate(${pointer.x} ${pointer.y})`} stroke={mint} strokeWidth=".28" fill="none">
      <path d="M-4 0H4M0 -4V4"/><circle r="1.6"/>
    </g>}
  </>;
}
