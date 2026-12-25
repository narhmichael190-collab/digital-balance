import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';

import NeckShoulderVisual from './NeckShoulderVisual';
import MovementVisual from './MovementVisual';
import FiveSensesVisual from './FiveSensesVisual';

type Phase = { duration?:number; index:number; progress:number; kind:string; title:string };
type Props = { activityId:string; phase:Phase; paused:boolean };
const clamp=(n:number,min=0,max=1)=>Math.max(min,Math.min(max,n));

function Breath({phase,progress}:{phase:Phase;progress:number}) {
  const t=clamp(progress/100), inhale=phase.kind==='inhale', exhale=phase.kind==='exhale';
  const scale=inhale ? .78 + .42*t : exhale ? 1.2 - .42*t : phase.title==='Settle' ? .82 : .9;
  const style={'--orb-scale':scale,'--ring-scale':.9+(scale-.78)*.78} as CSSProperties;
  const label=inhale?'Breathe in':exhale?'Breathe out':phase.title==='Finish'?'Rest':'Settle';
  return <div className="wb-breath-scene" style={style} aria-label={label}>
    <div className="wb-breath-aura"/><div className="wb-breath-ring wb-ring-outer"/><div className="wb-breath-ring wb-ring-middle"/>
    <div className="wb-breath-orb"><span>{label}</span><i/></div><div className="wb-breath-orbit"/><small>FOLLOW THE GENTLE RHYTHM</small>
  </div>;
}

// Screen Reset's look-away step.
function LookAway({progress}:{progress:number}) {
  const drift=Math.sin(clamp(progress/100)*Math.PI*2)*10;
  return <div className="wb-sense-scene wb-sense-sight" aria-label="SIGHT sensory guide">
    <svg viewBox="0 0 300 190" role="img" aria-label="Eye gently looking from side to side">
      <path d="M28 96Q150 20 272 96Q150 172 28 96Z" fill="#fffaf2" stroke="#986f69" strokeWidth="7" strokeLinejoin="round"/>
      <clipPath id="wb-eye-clip"><path d="M28 96Q150 20 272 96Q150 172 28 96Z"/></clipPath>
      <g clipPath="url(#wb-eye-clip)"><ellipse cx={150+drift} cy="96" rx="35" ry="43" fill="#80b9b0" stroke="#477b76" strokeWidth="5"/><circle cx={150+drift} cy="96" r="21" fill="#263d4a"/><circle cx={158+drift} cy="82" r="8" fill="#fff"/><path d="M35 96Q150 30 265 96" fill="none" stroke="#6f5552" strokeWidth="4" opacity=".5"/></g>
      <path d="M90 35Q150 7 210 35" fill="none" stroke="#9a6e68" strokeWidth="6" strokeLinecap="round"/>
      <path d="M112 157Q150 169 188 157" fill="none" stroke="#d8a18c" strokeWidth="3" strokeLinecap="round"/>
    </svg>
    <span className="wb-sense-label">SIGHT</span>
    <small>LET YOUR EYES EXPLORE THE ROOM</small>
  </div>;
}

// The session timer ticks four times a second; fill the gaps so movement is smooth.
function useSmoothSeconds(seconds:number,running:boolean){
  const [value,setValue]=useState(seconds);
  useEffect(()=>{
    if(!running){setValue(seconds);return;}
    const began=performance.now();
    let frame=requestAnimationFrame(function tick(now){
      setValue(seconds+Math.min(Math.max(now-began,0)/1000,.3));
      frame=requestAnimationFrame(tick);
    });
    return ()=>cancelAnimationFrame(frame);
  },[seconds,running]);
  return running?value:seconds;
}

function WalkScene({progress,step}:{progress:number;step:number}) {
  const t=clamp(progress/100);
  const marker=8+t*84;
  return <div className="wb-walk-scene wb-walk-scene-new">
    <svg viewBox="0 0 520 320" preserveAspectRatio="xMidYMid slice" role="img" aria-label="A peaceful green walking trail through rolling hills">
      <defs><linearGradient id="walkSkyNew" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#b9dce9"/><stop offset="1" stopColor="#e8efd9"/></linearGradient><linearGradient id="walkPathNew" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#e4d2ad"/><stop offset="1" stopColor="#b9a486"/></linearGradient></defs>
      <rect width="520" height="320" fill="url(#walkSkyNew)"/><circle cx="415" cy="62" r="34" fill="#f5d38d"/><circle cx="415" cy="62" r="52" fill="#f5d38d" opacity=".2"/>
      <g fill="#fff" opacity=".75"><path d="M45 78q-4-24 23-25q17-28 39-4q29-2 26 29H45Z"/><path d="M282 55q-3-17 17-19q13-20 29-2q23-1 22 21h-68Z"/></g>
      <path d="M0 190Q90 111 180 171T350 163T520 145V320H0Z" fill="#a8cba7"/><path d="M0 225Q110 151 205 207T400 183T520 181V320H0Z" fill="#78ad83"/><path d="M0 260Q100 207 205 235T410 220T520 210V320H0Z" fill="#568e69"/>
      <path d="M174 320Q209 272 229 228Q250 197 270 228Q292 272 346 320Z" fill="url(#walkPathNew)"/><path d="M248 320Q252 270 258 226" stroke="#f7edda" strokeWidth="3" strokeDasharray="9 11" fill="none"/>
      <g><path d="M82 201V158" stroke="#876c50" strokeWidth="9" strokeLinecap="round"/><circle cx="82" cy="143" r="30" fill="#5b936b"/><circle cx="62" cy="156" r="18" fill="#79a980"/><circle cx="101" cy="158" r="19" fill="#6a9c73"/><path d="M457 202V160" stroke="#876c50" strokeWidth="9" strokeLinecap="round"/><circle cx="457" cy="145" r="31" fill="#4f8864"/><circle cx="438" cy="158" r="18" fill="#73a77a"/><circle cx="477" cy="158" r="18" fill="#60986e"/></g>
      <g fill="#f5df9e"><circle cx="132" cy="268" r="5"/><circle cx="141" cy="260" r="4"/><circle cx="151" cy="269" r="4"/><circle cx="377" cy="280" r="5"/><circle cx="386" cy="271" r="4"/><circle cx="395" cy="281" r="4"/></g>
      <path d={`M${marker*5.2-8} 292l8-13 8 13-8 8Z`} fill="#fff8df" stroke="#4d8c70" strokeWidth="3"/>
    </svg>
    <div className="wb-walk-overlay"><span>YOUR WALK</span><strong>{step===0?'Step out':step===1?'Notice':'Breathe and return'}</strong><div className="wb-walk-progress"><i style={{width:marker+'%'}}/></div><small>THE PATH UNFOLDS AS YOU GO</small></div>
  </div>;
}

function ScreenReset({step,progress}:{step:number;progress:number}) {
  if(step===0)return <LookAway progress={progress}/>;
  if(step===1)return <NeckShoulderVisual step={0} seconds={progress/10}/>;
  if(step===2)return <div className="wb-hydration-scene"><div className="wb-glass"><span style={{height:(74-58*clamp(progress/100))+'%'}}/><i/></div><b>TAKE A WATER BREAK</b><small>IF YOU HAVE WATER NEARBY</small></div>;
  return <div className="wb-reset-finish"><div className="wb-reset-sun">✦</div><h3>Choose your next step</h3><p>Return to your day with a little more space.</p><small>PAUSE · CHOOSE · CONTINUE</small></div>;
}

export default function WellbeingVisual({activityId,phase,paused}:Props) {
  const [reducedMotion,setReducedMotion]=useState(()=>typeof window!=='undefined'&&Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches));
  useEffect(()=>{
    const media=window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if(!media)return;
    const update=()=>setReducedMotion(media.matches);
    update();media.addEventListener('change',update);
    return ()=>media.removeEventListener('change',update);
  },[]);
  const step=phase.index, progress=reducedMotion?25:phase.progress;
  const clock=useSmoothSeconds((phase.duration??60)*phase.progress/100,!paused&&!reducedMotion);
  const seconds=reducedMotion?2:clock;
  const pausedClass=paused||reducedMotion?' is-paused':'';
  const className='wellbeing-activity-visual wellbeing-visual wb-visual-engine'+pausedClass;
  if(activityId==='box-breathing')return <div className={className}><Breath phase={phase} progress={progress}/></div>;
  if(activityId==='grounding-5')return <div className={className}><FiveSensesVisual step={step} progress={progress} still={reducedMotion}/></div>;
  if(activityId==='desk-reset')return <div className={className}><ScreenReset step={step} progress={progress}/></div>;
  if(activityId==='walk-reset')return <div className={className}><WalkScene progress={progress} step={step}/></div>;
  if(activityId==='desk-stretch')return <div className={className}><NeckShoulderVisual step={step} seconds={seconds}/></div>;
  return <div className={className}><MovementVisual activityId={activityId} step={step} seconds={seconds}/></div>;
}
