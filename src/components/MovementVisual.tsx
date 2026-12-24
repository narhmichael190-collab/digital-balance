import './NeckShoulderVisual.css';

type P=[number,number];
type Joint='head'|'chest'|'hip'|'le'|'lh'|'re'|'rh'|'lk'|'lf'|'rk'|'rf';
type Pose=Record<Joint,P>&{side?:boolean};
const SKIN='#c98e6b', HAIR='#3b2a2e', PANTS='#4a5378';
const CUES:Record<string,string[]>={
  'morning-flow':['Reach up, lower slowly','Lean gently side to side','Fold forward, soft knees','Rise and open your arms'],
  'march-break':['March on the spot','Slow arm circles','Gentle half squat','Balance, with support if needed'],
  'balance-break':['Feet comfortably apart','Shift your weight slowly','Lift one foot, hold support','Return to both feet'],
};
const REST:Pose={head:[200,72],chest:[200,118],hip:[200,186],le:[156,158],lh:[148,198],re:[244,158],rh:[252,198],lk:[184,240],lf:[182,292],rk:[216,240],rf:[218,292]};
const pose=(over:Partial<Pose>):Pose=>({...REST,...over});
const UP=pose({le:[158,72],lh:[182,28],re:[242,72],rh:[218,28]});
const WIDE=pose({le:[128,116],lh:[88,112],re:[272,116],rh:[312,112]});
const SIDE=pose({side:true,le:[204,158],lh:[210,198],re:[196,158],rh:[198,198],lk:[196,240],lf:[194,292],rk:[208,240],rf:[208,292]});
const FOLD=pose({...SIDE,head:[284,200],chest:[250,176],hip:[180,188],le:[256,222],lh:[254,262],re:[244,222],rh:[240,262]});
const SQUAT=pose({...SIDE,head:[212,104],chest:[196,148],hip:[164,220],le:[238,160],lh:[282,156],re:[230,166],rh:[272,166],lk:[216,240],rk:[228,240]});
const LIFT=pose({...WIDE,rk:[238,232],rf:[222,262]});
const mix=(a:P,b:P,k:number):P=>[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k];
const move=(from:Pose,joints:Joint[],change:(p:P)=>P):Pose=>{
  const out={...from};
  joints.forEach(j=>{out[j]=change(from[j]);});
  return out;
};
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
  if(id==='morning-flow'){
    if(step===0)return blend(REST,UP,osc(8));
    if(step===1){
      const a=wave(8)*0.4, [ox,oy]=UP.hip;
      return move(UP,UPPER,([x,y])=>[ox+(x-ox)*Math.cos(a)-(y-oy)*Math.sin(a),oy+(x-ox)*Math.sin(a)+(y-oy)*Math.cos(a)]);
    }
    if(step===2)return blend(SIDE,FOLD,osc(10));
    return blend(REST,WIDE,osc(8));
  }
  if(id==='march-break'){
    if(step===0){
      const s=wave(1.8), l=Math.max(0,s), r=Math.max(0,-s);
      return pose({lk:[184-8*l,240-36*l],lf:[182,292-50*l],rk:[216+8*r,240-36*r],rf:[218,292-50*r],lh:[148,198-40*r],rh:[252,198-40*l]});
    }
    if(step===1){
      const x=Math.cos(t*2*Math.PI/3)*16, y=Math.sin(t*2*Math.PI/3)*22;
      return pose({...WIDE,lh:[88+x,112+y],le:[128+x/2,116+y/2],rh:[312-x,112+y],re:[272-x/2,116+y/2]});
    }
    if(step===2)return blend(SIDE,SQUAT,osc(6));
  }
  if(id==='balance-break'){
    if(step===0)return move(REST,UPPER,([x,y])=>[x,y-3*osc(5)]);
    if(step===1){
      const dx=wave(6)*18;
      return move(move(REST,[...UPPER,'hip'],([x,y])=>[x+dx,y]),['lk','rk'],([x,y])=>[x+dx/2,y]);
    }
    if(step===3)return move(REST,UPPER,([x,y])=>[x,y-3*osc(5)]);
  }
  const held=blend(REST,LIFT,Math.min(1,t/2));
  return move(held,UPPER,([x,y])=>[x+wave(4)*3,y]);
}

const limb=(points:P[],color:string,width:number)=><path d={'M'+points.map(p=>p.join(' ')).join('L')} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round"/>;

export default function MovementVisual({activityId,step,seconds}:{activityId:string;step:number;seconds:number}){
  const p=poseFor(activityId,step,seconds);
  const cue=CUES[activityId]?.[step]??'Move gently';
  const dx=p.chest[0]-p.hip[0], dy=p.chest[1]-p.hip[1], length=Math.hypot(dx,dy)||1;
  const across:P=[-dy/length,dx/length];
  const offset=(point:P,by:number):P=>[point[0]+across[0]*by,point[1]+across[1]*by];
  const ls=p.side?p.chest:offset(p.chest,-27), rs=p.side?p.chest:offset(p.chest,27);
  const lhip=p.side?p.hip:offset(p.hip,-16), rhip=p.side?p.hip:offset(p.hip,16);
  const tilt=Math.atan2(dx,-dy)*180/Math.PI;
  const [x,y]=p.head;
  const leg=(hip:P,knee:P,foot:P)=><g>{limb([hip,knee,foot],PANTS,25)}<ellipse cx={foot[0]+(p.side?8:0)} cy={foot[1]+4} rx="17" ry="8" fill={HAIR}/></g>;
  const arm=(shoulder:P,elbow:P,hand:P)=><g>{limb([shoulder,elbow,hand],SKIN,16)}{limb([shoulder,mix(shoulder,elbow,.6)],'var(--accent)',24)}<circle cx={hand[0]} cy={hand[1]} r="10" fill={SKIN}/></g>;
  return <figure className="wbn">
    <svg viewBox="0 0 400 320" role="img" aria-label={cue}>
      <circle cx="200" cy="160" r="142" className="wbn-halo"/>
      <ellipse cx="200" cy="302" rx="110" ry="9" className="wbn-shadow"/>
      {p.side&&<g opacity=".65">{arm(ls,p.le,p.lh)}</g>}
      {leg(lhip,p.lk,p.lf)}{leg(rhip,p.rk,p.rf)}
      {limb([p.chest,p.head],SKIN,18)}
      {p.side
        ? limb([p.chest,p.hip],'var(--accent)',44)
        : <path d={'M'+[ls,rs,rhip,lhip].map(q=>q.join(' ')).join('L')+'Z'} fill="var(--accent)" stroke="var(--accent)" strokeWidth="18" strokeLinejoin="round"/>}
      {!p.side&&arm(ls,p.le,p.lh)}
      {arm(rs,p.re,p.rh)}
      <g transform={`rotate(${tilt} ${x} ${y})`}>
        <circle cx={x} cy={y} r="27" fill={SKIN}/>
        <path d={`M${x-28} ${y}C${x-32} ${y-40} ${x+32} ${y-40} ${x+28} ${y}Q${x+16} ${y-18} ${x} ${y-18}Q${x-12} ${y-6} ${x-28} ${y}Z`} fill={HAIR}/>
        <circle cx={x-(p.side?22:0)} cy={y-33} r="12" fill={HAIR}/>
        <path d={p.side?`M${x+12} ${y}q5 4 10 0M${x+11} ${y+14}q6 3 11-1`:`M${x-15} ${y+1}q5 4 10 0M${x+5} ${y+1}q5 4 10 0M${x-8} ${y+14}q8 7 16 0`} fill="none" stroke={HAIR} strokeWidth="2.5" strokeLinecap="round"/>
      </g>
    </svg>
    <figcaption>{cue}</figcaption>
  </figure>;
}
