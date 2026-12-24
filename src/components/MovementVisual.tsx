import './NeckShoulderVisual.css';

type P=[number,number];
type Joint='head'|'chest'|'hip'|'le'|'lh'|'re'|'rh'|'lk'|'lf'|'rk'|'rf';
type Pose=Record<Joint,P>&{side?:boolean;seated?:boolean};
const SKIN='#e5a783', SHADE='#cc8b69', HAIR='#33222f', PANTS='#38426e', SOLE='#f4f4fb';
const CUES:Record<string,string[]>={
  'desk-stretch':['Roll your shoulders slowly','Ear toward shoulder, then switch','Reach long, round the upper back','Sit tall and breathe'],
  'morning-flow':['Reach up, lower slowly','Lean gently side to side','Fold forward, soft knees','Rise and open your arms'],
  'march-break':['March on the spot','Slow arm circles','Gentle half squat','Balance, with support if needed'],
  'balance-break':['Feet comfortably apart','Shift your weight slowly','Lift one foot, hold support','Return to both feet'],
};
const REST:Pose={head:[200,70],chest:[200,118],hip:[200,184],le:[158,156],lh:[149,194],re:[242,156],rh:[251,194],lk:[187,238],lf:[184,290],rk:[213,238],rf:[216,290]};
const pose=(over:Partial<Pose>):Pose=>({...REST,...over});
const UP=pose({le:[148,80],lh:[164,30],re:[252,80],rh:[236,30]});
const WIDE=pose({le:[130,120],lh:[92,116],re:[270,120],rh:[308,116]});
const SIDE=pose({side:true,le:[203,156],lh:[209,194],re:[197,156],rh:[201,194],lk:[197,238],lf:[194,290],rk:[207,238],rf:[208,290]});
const FOLD=pose({...SIDE,head:[280,200],chest:[246,174],hip:[180,188],le:[252,216],lh:[252,256],re:[242,216],rh:[238,256]});
const SQUAT=pose({...SIDE,head:[212,102],chest:[196,146],hip:[164,214],le:[232,160],lh:[272,154],re:[226,166],rh:[264,164],lk:[216,238],rk:[226,238]});
const LIFT=pose({...WIDE,rk:[234,232],rf:[222,264]});
const SEAT=pose({seated:true,head:[200,90],chest:[200,138],hip:[200,208],le:[154,180],lh:[172,228],re:[246,180],rh:[228,228],lk:[170,240],lf:[168,290],rk:[230,240],rf:[232,290]});
const SIT=pose({side:true,seated:true,head:[184,100],chest:[180,148],hip:[172,218],le:[188,188],lh:[220,214],re:[188,188],rh:[220,214],lk:[232,226],lf:[232,290],rk:[240,226],rf:[246,290]});
const REACH=pose({...SIT,head:[232,118],chest:[206,156],le:[250,160],lh:[292,152],re:[248,166],rh:[288,160]});
const mix=(a:P,b:P,k:number):P=>[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k];
const move=(from:Pose,joints:Joint[],change:(p:P)=>P):Pose=>{
  const out={...from};
  joints.forEach(j=>{out[j]=change(from[j]);});
  return out;
};
const turn=([x,y]:P,[ox,oy]:P,a:number):P=>[ox+(x-ox)*Math.cos(a)-(y-oy)*Math.sin(a),oy+(x-ox)*Math.sin(a)+(y-oy)*Math.cos(a)];
const ALL=Object.keys(REST) as Joint[];
const blend=(a:Pose,b:Pose,k:number):Pose=>{
  const out={...a};
  ALL.forEach(j=>{out[j]=mix(a[j],b[j],k);});
  return out;
};
const UPPER:Joint[]=['head','chest','le','lh','re','rh'];

function poseFor(id:string,step:number,t:number):Pose{
  const wave=(period:number)=>Math.sin(t*2*Math.PI/period);
  const osc=(period:number)=>(1-Math.cos(t*2*Math.PI/period))/2;
  const breathe=(base:Pose)=>move(base,UPPER,([x,y])=>[x,y-3*osc(5)]);
  if(id==='desk-stretch'){
    if(step===0)return move(SEAT,['le','re'],([x,y])=>[x+Math.sign(x-200)*Math.cos(t*Math.PI/2)*5,y+Math.sin(t*Math.PI/2)*8]);
    if(step===1)return move(SEAT,['head'],p=>turn(p,[200,124],wave(10)*0.45));
    if(step===2)return blend(SIT,REACH,osc(8));
    return breathe(SEAT);
  }
  if(id==='morning-flow'){
    if(step===0)return blend(REST,UP,osc(8));
    if(step===1)return move(UP,UPPER,p=>turn(p,UP.hip,wave(8)*0.34));
    if(step===2)return blend(SIDE,FOLD,osc(10));
    return blend(REST,WIDE,osc(8));
  }
  if(id==='march-break'){
    if(step===0){
      const s=wave(1.8), l=Math.max(0,s), r=Math.max(0,-s);
      return pose({lk:[187-8*l,238-34*l],lf:[184,290-48*l],rk:[213+8*r,238-34*r],rf:[216,290-48*r],lh:[149,194-38*r],rh:[251,194-38*l]});
    }
    if(step===1){
      const x=Math.cos(t*2*Math.PI/3)*15, y=Math.sin(t*2*Math.PI/3)*20;
      return pose({...WIDE,lh:[92+x,116+y],le:[130+x/2,120+y/2],rh:[308-x,116+y],re:[270-x/2,120+y/2]});
    }
    if(step===2)return blend(SIDE,SQUAT,osc(6));
  }
  if(id==='balance-break'){
    if(step===0||step===3)return breathe(REST);
    if(step===1){
      const dx=wave(6)*17;
      return move(move(REST,[...UPPER,'hip'],([x,y])=>[x+dx,y]),['lk','rk'],([x,y])=>[x+dx/2,y]);
    }
  }
  return move(blend(REST,LIFT,Math.min(1,t/2)),UPPER,([x,y])=>[x+wave(4)*3,y]);
}

// A rounded, tapered limb: wider at the first joint than at the second.
function Taper({a,b,from,to,color}:{a:P;b:P;from:number;to:number;color:string}){
  const length=Math.hypot(b[0]-a[0],b[1]-a[1])||1;
  const nx=-(b[1]-a[1])/length, ny=(b[0]-a[0])/length;
  return <g fill={color}>
    <path d={`M${a[0]+nx*from} ${a[1]+ny*from}L${b[0]+nx*to} ${b[1]+ny*to}L${b[0]-nx*to} ${b[1]-ny*to}L${a[0]-nx*from} ${a[1]-ny*from}Z`}/>
    <circle cx={a[0]} cy={a[1]} r={from}/><circle cx={b[0]} cy={b[1]} r={to}/>
  </g>;
}
const line=(d:string,color:string,width:number)=><path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round"/>;

function Arm({s,e,h}:{s:P;e:P;h:P}){
  const angle=Math.atan2(h[1]-e[1],h[0]-e[0])*180/Math.PI;
  const cuff=mix(s,e,.6);
  return <g>
    <Taper a={s} b={e} from={8.5} to={6.5} color={SKIN}/><Taper a={e} b={h} from={6.5} to={4.5} color={SKIN}/>
    {line(`M${mix(e,h,.82).join(' ')}L${mix(e,h,.9).join(' ')}`,'var(--accent)',11)}
    <g transform={`translate(${h[0]} ${h[1]}) rotate(${angle})`} fill={SKIN}>
      <path d="M-2-5Q10-8 16-3Q19 1 14 4Q7 8-2 5Z"/>{line('M3-5Q7-11 11-8',SKIN,4)}{line('M9 0L15 0',SHADE,1)}
    </g>
    <Taper a={s} b={cuff} from={11.5} to={9} color="var(--accent)"/>
    <Taper a={mix(s,cuff,.82)} b={cuff} from={9.4} to={9} color={SOLE}/>
  </g>;
}

function Leg({hip,knee,foot,side}:{hip:P;knee:P;foot:P;side?:boolean}){
  return <g>
    <Taper a={hip} b={knee} from={14} to={9.5} color={PANTS}/><Taper a={knee} b={foot} from={9.5} to={6} color={PANTS}/>
    {line(`M${hip.join(' ')}L${knee.join(' ')}L${mix(knee,foot,.8).join(' ')}`,'var(--accent)',2.5)}
    <g transform={`translate(${foot[0]} ${foot[1]})`}>
      {line('M-4-7H4',SOLE,5)}
      <path d={side?'M-8-4Q2-6 8-1Q20 1 21 7L-9 7Z':'M-9-3Q0-8 9-3Q13 6 10 8L-10 8Q-13 6-9-3Z'} fill="var(--accent)"/>
      {line(side?'M-9 9H21':'M-10 9H10',SOLE,4)}{line('M-3-1L4 1M-3 3L4 5',SOLE,1.6)}
    </g>
  </g>;
}

function Head({at,tilt,side,time}:{at:P;tilt:number;side?:boolean;time:number}){
  const open=time%4>3.82?.15:1;
  const sway=Math.sin(time*2.2)*5;
  return <g transform={`translate(${at[0]} ${at[1]}) rotate(${tilt})`}>
    <g transform={`rotate(${sway} ${side?-16:16} -20)`}>
      <path d={side?'M-12-22C-40-28-48 6-32 30C-32 12-22 14-13 6Z':'M14-24C44-30 44 8 32 34C32 16 20 10 17-2Z'} fill={HAIR}/>
    </g>
    <path d="M-21-6C-22-32 22-32 21-6C21 14 10 26 0 26C-10 26-21 14-21-6Z" fill={SKIN}/>
    {side?<>
      <path d="M19-4Q29 6 19 8Z" fill={SKIN}/>
      <circle cx="-5" cy="2" r="5" fill={SHADE}/>
      <ellipse cx="12" cy="-3" rx="2.6" ry={3*open} fill={HAIR}/>{line('M7-10Q12-13 18-10',HAIR,2)}
      {line('M11 14Q15 16 18 13','#9c4a4f',2.4)}
      <path d="M-22 2C-28-36 22-38 22-12C10-12 2-18-2-22C-6-10-12-6-22 2Z" fill={HAIR}/>
    </>:<>
      <circle cx="-21" cy="1" r="5" fill={SKIN}/><circle cx="21" cy="1" r="5" fill={SKIN}/>
      {[-8,8].map(x=><g key={x}><ellipse cx={x} cy="0" rx="2.8" ry={3.6*open} fill={HAIR}/>{open===1&&<circle cx={x+1} cy="-1.3" r="1" fill="#fff"/>}</g>)}
      {line('M-13-8Q-8-11-4-8M4-8Q8-11 13-8',HAIR,2)}{line('M0 3Q3 8 0 9',SHADE,1.8)}
      <path d="M-7 14Q0 17 7 14Q4 21 0 21Q-4 21-7 14Z" fill="#9c4a4f"/>
      <g fill="#e8747c" opacity=".35"><circle cx="-13" cy="9" r="4"/><circle cx="13" cy="9" r="4"/></g>
      <path d="M-23 0C-32-38 30-40 23 0C18-8 16-14 14-18C4-8-10-10-18-12Z" fill={HAIR}/>
    </>}
    {line(side?'M-19-16Q0-30 20-17':'M-22-13Q0-30 22-13','var(--accent)',4)}
    {line('M-10-24Q-2-28 8-26','#6b5066',2)}
  </g>;
}

function Plant({x,size}:{x:number;size:number}){
  return <g transform={`translate(${x} 300) scale(${size})`}>
    <g fill="#5fae86"><path d="M0-28C-30-34-32-62-28-70C-8-62 0-46 0-28Z"/><path d="M0-28C26-36 32-56 30-66C10-60 2-46 0-28Z"/></g>
    <path d="M0-28C-16-52-6-78 2-88C14-70 14-50 0-28Z" fill="#7cc49c"/>
    <path d="M-16-30H16L11 0H-11Z" fill="#d98d6a"/>{line('M-17-30H17','#e9a583',6)}
  </g>;
}

export default function MovementVisual({activityId,step,seconds}:{activityId:string;step:number;seconds:number}){
  const p=poseFor(activityId,step,seconds);
  const cue=CUES[activityId]?.[step]??'Move gently';
  const dx=p.chest[0]-p.hip[0], dy=p.chest[1]-p.hip[1], length=Math.hypot(dx,dy)||1;
  const spine=Math.atan2(dx,-dy)*180/Math.PI;
  const tilt=Math.atan2(p.head[0]-p.chest[0],p.chest[1]-p.head[1])*180/Math.PI;
  const local=(x:number,y:number):P=>turn([p.chest[0]+x,p.chest[1]+y*length/66],p.chest,spine*Math.PI/180);
  const roll=activityId==='desk-stretch'&&step===0?seconds*Math.PI/2:null;
  const sx=roll===null?0:Math.cos(roll)*5, sy=roll===null?0:Math.sin(roll)*10;
  const ls=p.side?local(0,-2):local(-27-sx,-2+sy), rs=p.side?local(0,-2):local(27+sx,-2+sy);
  const lhip=p.side?p.hip:local(-13,66), rhip=p.side?p.hip:local(13,66);
  return <figure className="wbn">
    <svg viewBox="0 0 400 320" role="img" aria-label={cue}>
      <circle cx="200" cy="160" r="142" className="wbn-halo"/>
      <Plant x={54} size={.9}/><Plant x={350} size={.65}/>
      <ellipse cx="200" cy="300" rx="122" ry="13" fill="var(--accent)" opacity=".35"/>
      <ellipse cx="200" cy="300" rx="70" ry="7" className="wbn-shadow"/>
      {p.seated&&(p.side
        ?line('M140 132V298M140 236H216M214 236V298','var(--muted)',9)
        :<g><rect x="146" y="120" width="108" height="108" rx="24" fill="var(--muted)" opacity=".55"/>{line('M142 230L136 298M258 230L264 298','var(--muted)',8)}<rect x="132" y="220" width="136" height="15" rx="7" fill="var(--muted)"/></g>)}
      {p.side&&<g opacity=".7"><Arm s={ls} e={p.le} h={p.lh}/></g>}
      <Leg hip={lhip} knee={p.lk} foot={p.lf} side={p.side}/><Leg hip={rhip} knee={p.rk} foot={p.rf} side={p.side}/>
      <Taper a={lhip} b={rhip} from={14} to={14} color={PANTS}/>
      <Taper a={local(0,-4)} b={mix(p.chest,p.head,.75)} from={9} to={8} color={SHADE}/>
      <g transform={`translate(${p.chest[0]} ${p.chest[1]}) rotate(${spine}) scale(1 ${length/66})`}>
        <path d={p.side?'M-4-16Q19-13 19 8Q18 26 13 40Q16 54 15 70L-15 70Q-19 50-16 30Q-22-10-4-16Z':`M-10-15Q${-31-sx}-13 ${-35-sx} ${2+sy}L-22 30Q-18 45-22 68L22 68Q18 45 22 30L${35+sx} ${2+sy}Q${31+sx}-13 10-15Q0-5-10-15Z`} fill="var(--accent)"/>
        <path d={p.side?'M-4-16Q-22-10-16 30Q-19 50-15 70L-5 70Q-11 30-4-16Z':'M22 30Q18 45 22 68L10 68Q10 40 24 8Z'} fill="#000" opacity=".14"/>
        {line(p.side?'M-2-15Q8-8 15-12':'M-10-15Q0-5 10-15',SOLE,3)}
        {line(p.side?'M5 10Q14 22 9 36':'M-24 8Q-13 22-15 40','#fff',3)}
        <path d={p.side?'M-16 56H15L15 72H-15Z':'M-21 56H21L23 72H-23Z'} fill={PANTS}/>
        {line(p.side?'M-15 57H14':'M-20 57H20',SOLE,3)}
      </g>
      {!p.side&&<Arm s={ls} e={p.le} h={p.lh}/>}
      <Arm s={rs} e={p.re} h={p.rh}/>
      <Head at={p.head} tilt={p.side?tilt-(Math.abs(tilt)>60?20:0):tilt} side={p.side} time={seconds}/>
      {activityId==='desk-stretch'&&<g>
        {step===0&&<><path d="M118 176a28 28 0 1 1 22-40m1-15v16h-16" className="wbn-arrow"/><path d="M282 176a28 28 0 1 0-22-40m-1-15v16h16" className="wbn-arrow"/></>}
        {step===1&&<path d="M148 68Q158 36 188 30m-12-6 12 6-8 11M252 68Q242 36 212 30m12-6-12 6 8 11" className="wbn-arrow"/>}
        {step===2&&<><path d="M290 120h48m-12-10 12 10-12 10" className="wbn-arrow"/><path d="M152 204Q134 166 168 134" className="wbn-focus"/></>}
      </g>}
    </svg>
    <figcaption>{cue}</figcaption>
  </figure>;
}
