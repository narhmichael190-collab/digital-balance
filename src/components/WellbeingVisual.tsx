import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';

import NeckShoulderVisual from './NeckShoulderVisual';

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

function Sense({step,progress}:{step:number;progress:number}) {
  const t=clamp(progress/100), drift=Math.sin(t*Math.PI*2)*10;
  const name=['SIGHT','HEARING','FEEL','SMELL','TASTE'][step]??'SIGHT';
  return <div className={'wb-sense-scene wb-sense-'+name.toLowerCase()} aria-label={name+' sensory guide'}>
    {step===0&&<svg viewBox="0 0 300 190" role="img" aria-label="Eye gently looking from side to side">
      <path d="M28 96Q150 20 272 96Q150 172 28 96Z" fill="#fffaf2" stroke="#986f69" strokeWidth="7" strokeLinejoin="round"/>
      <clipPath id="wb-eye-clip"><path d="M28 96Q150 20 272 96Q150 172 28 96Z"/></clipPath>
      <g clipPath="url(#wb-eye-clip)"><ellipse cx={150+drift} cy="96" rx="35" ry="43" fill="#80b9b0" stroke="#477b76" strokeWidth="5"/><circle cx={150+drift} cy="96" r="21" fill="#263d4a"/><circle cx={158+drift} cy="82" r="8" fill="#fff"/><path d="M35 96Q150 30 265 96" fill="none" stroke="#6f5552" strokeWidth="4" opacity=".5"/></g>
      <path d="M90 35Q150 7 210 35" fill="none" stroke="#9a6e68" strokeWidth="6" strokeLinecap="round"/>
      <path d="M112 157Q150 169 188 157" fill="none" stroke="#d8a18c" strokeWidth="3" strokeLinecap="round"/>
    </svg>}
    {step===1&&<svg viewBox="0 0 300 190" role="img" aria-label="Detailed ear listening to nearby sounds">
      <path d="M145 24C94 15 67 54 75 103C80 132 100 160 126 160C149 160 161 143 157 126C154 112 140 105 128 111C117 117 119 132 129 136" fill="#eab99b" stroke="#986d60" strokeWidth="7" strokeLinecap="round"/>
      <path d="M137 47C105 38 94 65 101 91C106 108 121 113 135 100C147 89 138 72 126 77" fill="none" stroke="#f8d9c0" strokeWidth="10" strokeLinecap="round"/>
      <path d="M178 54Q215 94 178 134M197 34Q252 94 197 154M164 75Q183 94 164 113" fill="none" stroke="#76bfa4" strokeWidth="5" strokeLinecap="round" opacity={.45+.55*t}/>
      <circle cx="121" cy="95" r="5" fill="#a76f61"/>
    </svg>}
    {step===2&&<svg viewBox="0 0 300 190" role="img" aria-label="Hand feeling the texture of a soft surface">
      <rect x="42" y="119" width="216" height="32" rx="14" fill="#b9d8c3" stroke="#6d9d82" strokeWidth="3"/>
      {Array.from({length:9},(_,i)=><path key={i} d={`M${58+i*23} 127v16`} stroke="#6d9d82" strokeWidth="3" strokeLinecap="round" opacity=".65"/>)}
      <path d="M104 125Q92 118 94 99L99 54Q100 43 110 44Q120 45 119 57L117 87L124 37Q126 25 137 28Q148 31 145 43L138 87L151 48Q156 37 166 42Q176 47 171 59L157 99L177 78Q186 69 194 77Q202 85 194 96L171 128Q151 148 124 139Z" fill="#edc09e" stroke="#986f69" strokeWidth="4" strokeLinejoin="round"/>
      <path d="M75 75q-15 12 0 24M61 65q-25 21 0 43M215 68q18 12 0 26" fill="none" stroke="#76bfa4" strokeWidth="4" strokeLinecap="round" opacity={.4+.6*t}/>
      <circle cx="146" cy="117" r={8+5*t} fill="none" stroke="#76bfa4" strokeWidth="3"/>
    </svg>}
    {step===3&&<svg viewBox="0 0 300 190" role="img" aria-label="Side profile noticing a gentle scent">
      <path d="M130 35Q104 51 110 92Q113 110 99 122Q91 130 106 137Q121 145 142 137L158 127Q170 118 160 107L151 93Q149 78 157 68Q163 49 145 37Z" fill="#efc3a4" stroke="#986f69" strokeWidth="4"/>
      <path d="M119 47Q131 39 143 47" fill="none" stroke="#9c6d62" strokeWidth="4" strokeLinecap="round"/>
      <path d="M145 101q9 8 18 1M129 121q9 5 17 0" fill="none" stroke="#a66e65" strokeWidth="3" strokeLinecap="round"/>
      <path d="M188 56C218 40 230 62 211 78C193 93 225 104 246 87M190 117C215 103 234 120 218 137" fill="none" stroke="#76bfa4" strokeWidth="5" strokeLinecap="round" opacity={.4+.6*t}/>
      <circle cx="139" cy="82" r="3.5" fill="#5d4a49"/>
    </svg>}
    {step===4&&<svg viewBox="0 0 300 190" role="img" aria-label="Taste illustration with lips, tongue and a fruit cue">
      <path d="M53 90Q150 22 247 90Q219 148 150 149Q81 148 53 90Z" fill="#b65f69" stroke="#854952" strokeWidth="5"/>
      <path d="M65 89Q150 54 235 89Q214 111 150 112Q86 111 65 89Z" fill="#fff5ec"/>
      <path d="M99 119Q150 100 201 119Q186 159 150 160Q114 159 99 119Z" fill="#e98d99" stroke="#b85f70" strokeWidth="4"/>
      <path d="M150 122v25" stroke="#c86e7b" strokeWidth="3" strokeLinecap="round"/>
      <circle cx="232" cy="42" r="17" fill="#e9a36f"/><path d="M231 23q8-14 19-9" fill="none" stroke="#6c9c70" strokeWidth="5" strokeLinecap="round"/>
      <path d="M80 42l-8-10M150 30V16M220 42l8-10" stroke="#76bfa4" strokeWidth="4" strokeLinecap="round" opacity={.45+.55*t}/>
    </svg>}
    <span className="wb-sense-label">{name}</span>
    <small>{['LET YOUR EYES EXPLORE THE ROOM','NOTICE SOUNDS NEAR AND FAR','NOTICE CONTACT AND TEXTURE','NOTICE THE AIR AROUND YOU','NOTICE A LINGERING TASTE'][step]??'NOTICE WITHOUT RUSHING'}</small>
  </div>;
}

function MiniPose({kind,active}:{kind:string;active:boolean}) {
  const stroke=active?'var(--accent)':'var(--muted)';
  return <svg viewBox="0 0 120 100" className="wb-mini-pose" aria-hidden="true" style={{opacity:active?1:.56}}>
    {kind==='reach'&&<><circle cx="60" cy="20" r="9" fill="#e9bd9a"/><path d="M60 31v37M60 39L34 7M60 39L86 7M60 68L43 91M60 68L77 91" stroke={stroke} strokeWidth="8" strokeLinecap="round" fill="none"/><path d="M22 20Q16 7 25 2M98 20Q104 7 95 2" stroke={stroke} strokeWidth="3" fill="none"/></>}
    {kind==='bend'&&<><circle cx="60" cy="20" r="9" fill="#e9bd9a"/><path d="M60 31L51 65M54 42L28 57M54 42L82 52M51 65L35 91M51 65L77 89" stroke={stroke} strokeWidth="8" strokeLinecap="round" fill="none"/><path d="M91 25q13 14 0 28" stroke={stroke} strokeWidth="3" fill="none"/></>}
    {kind==='fold'&&<><circle cx="82" cy="35" r="9" fill="#e9bd9a"/><path d="M75 43L48 61L25 62M48 61L42 91M48 61L70 91M67 47L44 39" stroke={stroke} strokeWidth="8" strokeLinecap="round" fill="none"/></>}
    {kind==='step'&&<><path d="M27 76q-4-21 8-28q15-3 18 15l2 13q-13 8-28 0ZM70 50q-4-21 8-28q15-3 18 15l2 13q-13 8-28 0Z" fill="#9fc8b0" stroke={stroke} strokeWidth="3"/><path d="M42 22l-4-9m49 9 4-9" stroke={stroke} strokeWidth="3" strokeLinecap="round"/></>}
    {kind==='arms'&&<><path d="M60 30v50M60 42L26 22M60 42L94 22M60 80L42 94M60 80L78 94" stroke={stroke} strokeWidth="8" strokeLinecap="round" fill="none"/><path d="M17 37Q5 16 27 7M103 37Q115 16 93 7" stroke={stroke} strokeWidth="3" fill="none"/></>}
    {kind==='squat'&&<><circle cx="60" cy="17" r="9" fill="#e9bd9a"/><path d="M60 28L60 49L39 65L35 91M60 49L81 65L85 91M60 35L34 49M60 35L86 49" stroke={stroke} strokeWidth="8" strokeLinecap="round" fill="none"/></>}
    {kind==='feet'&&<><path d="M35 22q-9 13-4 36l10 23q7 7 16 0l-5-29q-2-19-17-30ZM83 22q9 13 4 36L77 81q-7 7-16 0l5-29q2-19 17-30Z" fill="#e7c3a6" stroke={stroke} strokeWidth="3"/><path d="M60 10v80" stroke={stroke} strokeDasharray="4 5" opacity=".6"/></>}
    {kind==='balance'&&<><circle cx="60" cy="17" r="9" fill="#e9bd9a"/><path d="M60 28v34M60 38L32 48M60 38L88 48M60 62L42 90M60 62L78 70L93 88" stroke={stroke} strokeWidth="8" strokeLinecap="round" fill="none"/><path d="M18 94H102" stroke={stroke} strokeWidth="3" strokeLinecap="round"/></>}
  </svg>;
}

function MovementGuide({activityId,step}:{activityId:string;step:number}) {
  const configs:Record<string,{title:string;hint:string;poses:string[];labels:string[]}> = {
    'desk-stretch':{title:'Move with ease',hint:'Follow the highlighted guide. Keep every movement small and comfortable.',poses:['arms','bend','reach','arms'],labels:['Shoulders','Neck','Upper back','Reset']},
    'morning-flow':{title:'A gentle flow',hint:'Move between these comfortable positions at your own pace.',poses:['reach','bend','fold','reach'],labels:['Reach up','Side bend','Forward fold','Rise']},
    'march-break':{title:'Find your rhythm',hint:'Alternate sides slowly. There is no need to rush.',poses:['step','arms','squat','balance'],labels:['March','Arm circles','Half squat','Balance']},
    'balance-break':{title:'Find your balance',hint:'Stay near a stable support if you need one. Keep your gaze steady.',poses:['feet','balance','balance','feet'],labels:['Set your feet','Shift gently','Balance','Return']},
  };
  const c=configs[activityId]??configs['desk-stretch'];
  return <div className={'wb-movement-guide wb-guide-'+activityId}>
    <div className="wb-guide-art">
      <div className="wb-guide-orbit"/><div className="wb-guide-main"><MiniPose kind={c.poses[Math.min(step,c.poses.length-1)]} active/></div>
      <div className="wb-guide-arrows" aria-hidden="true">↗ <span>·</span> ↘</div>
      <div className="wb-guide-caption">{c.labels[Math.min(step,c.labels.length-1)]}</div>
    </div>
    <div className="wb-guide-copy"><span>GUIDED MOVEMENT</span><h3>{c.title}</h3><p>{c.hint}</p>
      <div className="wb-guide-sequence">{c.poses.map((pose,i)=><div className={'wb-guide-step'+(i===step?' is-active':'')} key={i}><MiniPose kind={pose} active={i===step}/><small>{c.labels[i]}</small></div>)}</div>
    </div>
  </div>;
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
  if(step===0)return <Sense step={0} progress={progress}/>;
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
  const pausedClass=paused||reducedMotion?' is-paused':'';
  const captions:Record<string,string[]> = {
    'desk-stretch':['SLOW SHOULDER ROLLS','GENTLE NECK TILTS','REACH FORWARD','RESET YOUR POSTURE'],
    'morning-flow':['REACH UP · LOWER SLOWLY','LEAN SIDE TO SIDE','HINGE FORWARD COMFORTABLY','RISE AND STAND TALL'],
    'march-break':['MARCH ON THE SPOT','ADD SLOW ARM CIRCLES','CONTROLLED HALF-SQUATS','SLOW STANDING BALANCE'],
    'balance-break':['FIND A COMFORTABLE BASE','SHIFT WEIGHT SIDE TO SIDE','BALANCE WITH SUPPORT IF NEEDED','RETURN TO BOTH FEET'],
    'walk-reset':['WALK AT AN EASY PACE','LOOK AND LISTEN AROUND YOU','KEEP A COMFORTABLE BREATH','FINISH YOUR WALK DELIBERATELY'],
  };
  const className='wellbeing-activity-visual wellbeing-visual wb-visual-engine'+pausedClass;
  if(activityId==='box-breathing')return <div className={className}><Breath phase={phase} progress={progress}/></div>;
  if(activityId==='grounding-5')return <div className={className}><Sense step={step} progress={progress}/></div>;
  if(activityId==='desk-reset')return <div className={className}><ScreenReset step={step} progress={progress}/></div>;
  if(activityId==='walk-reset')return <div className={className}><WalkScene progress={progress} step={step}/></div>;
  if(activityId==='desk-stretch')return <div className={className}><NeckShoulderVisual step={step} seconds={reducedMotion?1:(phase.duration??60)*phase.progress/100}/></div>;
  return <div className={className}><MovementGuide activityId={activityId} step={step}/><small className="wb-visual-caption">{captions[activityId]?.[step]??'MOVE GENTLY · AT YOUR OWN PACE'}</small></div>;
}
