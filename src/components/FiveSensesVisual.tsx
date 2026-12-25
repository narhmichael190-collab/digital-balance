import type { ReactNode } from 'react';
import './FiveSensesVisual.css';

// One scene per sense. Cues appear one at a time to match the count in the step text.
const SENSES=[
  {name:'Sight',count:5,cue:'Find something new with each frame'},
  {name:'Hearing',count:3,cue:'Listen for one sound, then the next'},
  {name:'Touch',count:4,cue:'Rest your attention on each contact point'},
  {name:'Smell',count:1,cue:'Notice the air as you breathe normally'},
  {name:'Taste',count:1,cue:'Let your mouth and jaw rest'},
];
const SKIN='#e5a783', SHADE='#cc8b69', HAIR='#33222f', SHIRT='#7b6fd0', PANTS='#38426e', INK='#3d3a52';

function Cue({on,children}:{on:boolean;children:ReactNode}) {
  return <g className={'fs-cue'+(on?' is-on':'')}>{children}</g>;
}
// Viewfinder corners around a noticed object.
const Frame=({x,y,w,h}:{x:number;y:number;w:number;h:number})=>
  <path className="fs-frame" d={`M${x} ${y+12}v-12h12M${x+w-12} ${y}h12v12M${x+w} ${y+h-12}v12h-12M${x+12} ${y+h}h-12v-12`}/>;

const Room=()=><>
  <rect width="320" height="220" rx="18" fill="#f6ead9"/><path d="M0 172H320V202Q320 220 302 220H18Q0 220 0 202Z" fill="#d9b792"/>
</>;

function Sight({lit}:{lit:number}) {
  return <><Room/>
    <rect x="24" y="28" width="86" height="78" rx="8" fill="#bfe3ee" stroke="#fff" strokeWidth="6"/><path d="M28 92q24-30 46-8q16-14 32 2v17H28Z" fill="#7fb58c"/><circle cx="88" cy="50" r="10" fill="#f6c65f"/><path d="M67 28v78" stroke="#fff" strokeWidth="4"/>
    <rect x="134" y="34" width="52" height="42" rx="4" fill="#fff" stroke="#a9775c" strokeWidth="4"/><path d="M140 70l14-20 10 12 7-8 9 16Z" fill="#ee8f7a"/>
    <path d="M262 74v98M244 172h36" stroke={INK} strokeWidth="5" strokeLinecap="round"/><path d="M242 76l10-30h20l10 30Z" fill="#f2b84b"/>
    <path d="M52 172l-5-28h34l-5 28Z" fill="#c9705a"/><path d="M64 144c-30-4-28-30-24-32c20 2 26 18 24 32c0-24 6-40 20-40c6 18-4 34-20 40" fill="#4f9472"/>
    <path d="M122 140h96M134 140v40M206 140v40" stroke="#8d6248" strokeWidth="7" strokeLinecap="round"/><path d="M158 118h24v16q0 6-6 6h-12q-6 0-6-6Z" fill={SHIRT}/><path d="M182 123q12 1 0 11" fill="none" stroke={SHIRT} strokeWidth="4"/>
    <Cue on={lit>0}><Frame x={16} y={20} w={102} h={94}/></Cue><Cue on={lit>1}><Frame x={126} y={26} w={68} h={58}/></Cue><Cue on={lit>2}><Frame x={234} y={38} w={56} h={46}/></Cue><Cue on={lit>3}><Frame x={32} y={96} w={66} h={82}/></Cue><Cue on={lit>4}><Frame x={148} y={108} w={50} h={38}/></Cue>
  </>;
}

function Hearing({lit}:{lit:number}) {
  return <><Room/>
    <rect x="22" y="26" width="112" height="100" rx="8" fill="#bfe3ee" stroke="#fff" strokeWidth="6"/><path d="M26 108q50-14 104-4" fill="none" stroke="#8d6248" strokeWidth="6" strokeLinecap="round"/><ellipse cx="66" cy="90" rx="19" ry="15" fill="#ee8f7a"/><circle cx="80" cy="78" r="10" fill="#ee8f7a"/><path d="M89 76l11 3-11 5Z" fill="#f2b84b"/><circle cx="82" cy="76" r="2" fill={INK}/><path d="M50 90l-18-8 4 17Z" fill="#c9705a"/>
    <circle cx="246" cy="62" r="30" fill="#fff" stroke={INK} strokeWidth="5"/><path d="M246 44v18l13 8" fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round"/>
    <path d="M160 172h132" stroke="#8d6248" strokeWidth="8" strokeLinecap="round"/><path d="M196 168q-8-44 30-44t30 44Z" fill="#5aa9a0"/><path d="M198 150l-22-18M208 126q18-22 36 0" fill="none" stroke="#3f837c" strokeWidth="7" strokeLinecap="round"/>
    <Cue on={lit>0}><path className="fs-wave" d="M108 62q10 14 0 28M120 54q18 22 0 44"/></Cue>
    <Cue on={lit>1}><path className="fs-wave" d="M206 46q-10 16 0 32M194 38q-18 24 0 48"/></Cue>
    <Cue on={lit>2}><path className="fs-wave" d="M170 122q-12-10 0-20t0-20M186 116q-10-8 0-16t0-16"/></Cue>
  </>;
}

function Touch({lit}:{lit:number}) {
  const spot=(x:number,y:number,rx:number,ry:number,label:string,tx:number,ty:number,on:boolean)=>
    <Cue on={on}><ellipse className="fs-spot" cx={x} cy={y} rx={rx} ry={ry}/><text x={tx} y={ty}>{label}</text></Cue>;
  return <><Room/>
    <path d="M104 52v116M104 148h86M110 148v40M184 148v40" fill="none" stroke="#8d6248" strokeWidth="9" strokeLinecap="round"/>
    <path d="M130 140h66v46" fill="none" stroke={PANTS} strokeWidth="22" strokeLinecap="round" strokeLinejoin="round"/><path d="M192 191h24" stroke={INK} strokeWidth="11" strokeLinecap="round"/>
    <path d="M128 136V88" stroke={SHIRT} strokeWidth="34" strokeLinecap="round"/><path d="M131 92l8 32 34 6" fill="none" stroke="#9b90e0" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round"/><circle cx="177" cy="130" r="8" fill={SKIN}/>
    <path d="M131 76v-10" stroke={SHADE} strokeWidth="11"/><circle cx="134" cy="52" r="19" fill={SKIN}/><path d="M114 56q-4-30 24-27q15 2 16 17q-18 1-26-8q-1 13-14 18" fill={HAIR}/><path d="M141 52q4 3 8 0" fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round"/>
    {spot(204,193,30,8,'Feet',242,196,lit>0)}{spot(142,152,30,9,'Seat',62,166,lit>1)}{spot(108,106,9,30,'Back',62,98,lit>2)}{spot(176,130,15,13,'Hands',200,120,lit>3)}
  </>;
}

function Smell({t}:{t:number}) {
  return <><Room/>
    <rect x="42" y="22" width="236" height="142" rx="10" fill="#cfe9ef" stroke="#fff" strokeWidth="8"/><path d="M46 132q60-44 112-10q50-34 116 4v34H46Z" fill="#8dc19a"/><path d="M30 172h260" stroke="#8d6248" strokeWidth="10" strokeLinecap="round"/>
    <path d="M84 168l-7-38h42l-7 38Z" fill={SHIRT}/><path d="M98 130V92M98 118q-22-4-24-24M98 112q22-2 26-20" fill="none" stroke="#4f9472" strokeWidth="4"/>
    {[[98,86],[72,88],[126,86]].map(([x,y])=><g key={x}><circle cx={x} cy={y} r="11" fill="#ee8f7a"/><circle cx={x} cy={y} r="4" fill="#f9d77e"/></g>)}
    <path d="M200 136h44v22q0 10-10 10h-24q-10 0-10-10Z" fill="#f2b84b"/><path d="M244 142q18 2 0 18" fill="none" stroke="#f2b84b" strokeWidth="6"/>
    {['M212 128q-16-18 0-34t-2-36','M232 128q18-20 2-38t6-32','M126 74q22-20 44-6t34-16'].map((d,i)=>
      <path key={d} className="fs-scent" d={d} pathLength="100" strokeDasharray="100" strokeDashoffset={100-100*Math.min(1,Math.max(0,t*2.4-i*.35))}/>)}
  </>;
}

function Taste() {
  return <><Room/>
    <path d="M92 220q4-62 68-62t68 62Z" fill={SHIRT}/><path d="M146 140h28v26q-14 14-28 0Z" fill={SHADE}/>
    <ellipse cx="160" cy="96" rx="48" ry="56" fill={SKIN}/><path d="M110 102q-12-74 52-72q54 2 50 64q-36 0-58-32q-10 30-44 40" fill={HAIR}/>
    <path d="M130 100q9 7 18 0M172 100q9 7 18 0" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round"/><path d="M160 106l-5 16h8" fill="none" stroke={SHADE} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/><path d="M146 134q14 9 28 0" fill="none" stroke="#a9495c" strokeWidth="4" strokeLinecap="round"/>
    <path d="M30 196h68M226 196h68" stroke="#8d6248" strokeWidth="7" strokeLinecap="round"/><path d="M46 146h34l-4 46H50Z" fill="#bfe3ee" stroke="#6fa9bd" strokeWidth="3"/><circle cx="260" cy="174" r="19" fill="#f29a4a"/><path d="M260 155q8-14 20-8q-6 12-20 8" fill="#4f9472"/>
    <path className="fs-wave" d="M108 124q-9 12 0 24M212 124q9 12 0 24"/>
  </>;
}

export default function FiveSensesVisual({step,progress,still}:{step:number;progress:number;still:boolean}) {
  const index=Math.min(Math.max(step,0),SENSES.length-1), sense=SENSES[index];
  const t=Math.min(Math.max(progress/100,0),1);
  const lit=still?sense.count:Math.min(sense.count,Math.floor(t*sense.count)+1);
  return <figure className="fs">
    <svg viewBox="0 0 320 220" role="img" aria-label={sense.name+' grounding scene'}>
      {index===0?<Sight lit={lit}/>:index===1?<Hearing lit={lit}/>:index===2?<Touch lit={lit}/>:index===3?<Smell t={still?1:t}/>:<Taste/>}
    </svg>
    {sense.count>1&&<div className="fs-count" aria-hidden="true">{Array.from({length:sense.count},(_,i)=><i key={i} className={i<lit?'is-on':''}/>)}</div>}
    <figcaption>{sense.cue}</figcaption>
  </figure>;
}
