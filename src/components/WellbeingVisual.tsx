import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';

type Phase = { index:number; progress:number; kind:string; title:string };
type Props = { activityId:string; phase:Phase; paused:boolean };
const clamp=(n:number,min=0,max=1)=>Math.max(min,Math.min(max,n));
const wave=(t:number,cycles=1)=>Math.sin(clamp(t)*Math.PI*2*cycles);
type Pose={x:number;y:number;torso:number;head:number;la:number;ra:number;le:number;re:number;ll:number;rl:number;lk:number;rk:number;llift:number;rlift:number};

function poseFor(id:string,step:number,t:number):Pose {
  const s=wave(t), f=wave(t,2);
  const p:Pose={x:0,y:0,torso:0,head:0,la:0,ra:0,le:0,re:0,ll:0,rl:0,lk:0,rk:0,llift:0,rlift:0};
  if(id==='desk-stretch'){
    if(step===0){p.torso=f*2;p.la=s*16;p.ra=-s*16;p.le=10;p.re=-10;}
    if(step===1)p.head=s*13;
    if(step===2){p.la=-58;p.ra=58;p.le=-5;p.re=5;p.torso=-3;}
    if(step===3){p.torso=f*1.2;p.la=-3;p.ra=3;}
  } else if(id==='morning-flow'){
    if(step===0){const rise=t<.5?t*2:2-t*2;const v=rise*rise*(3-2*rise);p.la=150*v;p.ra=-150*v;p.y=-3*Math.sin(t*Math.PI);}
    if(step===1){p.torso=s*10;p.head=-s*5;p.la=28+s*5;p.ra=-28+s*5;}
    if(step===2){const v=t*t*(3-2*t);p.torso=22*v;p.head=-10*v;p.la=12;p.ra=-12;p.y=5*v;}
    if(step===3){const v=1-t*t*(3-2*t);p.torso=22*v;p.head=-10*v;p.la=0;p.ra=0;}
  } else if(id==='march-break'){
    if(step===0){p.ll=23*s;p.rl=-23*s;p.lk=12+18*Math.max(0,s);p.rk=12+18*Math.max(0,-s);p.la=-19*s;p.ra=19*s;p.le=14;p.re=-14;p.y=Math.abs(f)*-3;}
    if(step===1){p.ll=10*s;p.rl=-10*s;p.la=70+55*s;p.ra=-70-55*s;p.le=22;p.re=-22;p.y=Math.abs(f)*-2;}
    if(step===2){const v=Math.sin(t*Math.PI);p.y=12*v;p.ll=-17*v;p.rl=17*v;p.lk=30*v;p.rk=30*v;p.torso=3*v;}
    if(step===3){const first=t<.5;const v=first?t*2:(t-.5)*2;const eased=v*v*(3-2*v);p.rl=-28*(first?eased:1-eased);p.rlift=12*(first?eased:1-eased);p.ll=25*(first?0:eased);p.llift=12*(first?0:eased);p.la=first?-20:-25;p.ra=first?25:20;p.torso=3;}
  } else if(id==='balance-break'){
    if(step===1){p.x=8*s;p.torso=-5*s;p.la=-10*s;p.ra=10*s;p.ll=5*s;p.rl=-5*s;}
    if(step===2){const first=t<.5;const raw=first?t*2:(t-.5)*2;const v=raw*raw*(3-2*raw);const right=first?v:1-v;const left=first?0:v;p.rl=-34*right;p.rlift=13*right;p.rk=28*right;p.ll=30*left;p.llift=13*left;p.lk=28*left;p.la=first?-20:-25;p.ra=first?25:20;p.le=12;p.re=-12;p.torso=-4*(right-left);}
    if(step===3){const v=1-t*t*(3-2*t);p.ll=30*v;p.llift=13*v;p.lk=28*v;p.la=-25*v;p.ra=20*v;p.torso=1.5*s;}
  } else if(id==='walk-reset'){
    if(step===0||step===3){const pace=step===3 ? .65 : 1;p.ll=22*s*pace;p.rl=-22*s*pace;p.lk=10+15*Math.max(0,s)*pace;p.rk=10+15*Math.max(0,-s)*pace;p.la=-17*s*pace;p.ra=17*s*pace;p.le=12;p.re=-12;p.y=Math.abs(f)*-2.5*pace;}
    if(step===1)p.head=10*s;
    if(step===2)p.torso=1.2*s;
  } else if(id==='desk-reset'){
    if(step===1){p.la=18+8*s;p.ra=-18-8*s;p.le=20;p.re=-20;p.torso=2*s;}
    if(step===3){p.head=3*s;p.la=-4;p.ra=4;}
  }
  return p;
}

function Person({pose,label}:{pose:Pose;label:string}) {
  const smoothStyle:CSSProperties={transition:'transform 240ms linear'};
  return <svg className="wb-person-svg" viewBox="0 0 320 278" role="img" aria-label={label}>
    <defs>
      <linearGradient id="wb-shirt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--wb-shirt-light)"/><stop offset="1" stopColor="var(--wb-shirt)"/></linearGradient>
      <linearGradient id="wb-skin" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#f2c8a6"/><stop offset="1" stopColor="#c98768"/></linearGradient>
      <linearGradient id="wb-pants" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#526b88"/><stop offset="1" stopColor="#35485f"/></linearGradient>
      <filter id="wb-shadow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="5"/></filter>
    </defs>
    <ellipse cx="160" cy="250" rx="72" ry="9" fill="var(--wb-shadow)" opacity=".55" filter="url(#wb-shadow)"/>
    <path d="M44 250H276" stroke="var(--wb-ground)" strokeWidth="2" strokeLinecap="round"/>
    <g transform={`translate(${pose.x} ${pose.y})`}>
      <g transform="translate(160 120)">
        <g className="wb-joint" style={{...smoothStyle,transform:`rotate(${pose.torso}deg)`,transformOrigin:'0 0'}}>
          <g transform="translate(-160 -120)">
            <path d="M137 112Q160 103 183 112L190 174Q160 190 130 174Z" fill="url(#wb-shirt)" stroke="var(--wb-outline)" strokeWidth="2.5"/>
            <path d="M145 119Q160 126 175 119M151 143Q160 148 169 143" fill="none" stroke="rgba(255,255,255,.28)" strokeWidth="2.5" strokeLinecap="round"/>
            <path d="M137 119Q129 116 126 125M183 119Q191 116 194 125" fill="none" stroke="var(--wb-shirt-light)" strokeWidth="8" strokeLinecap="round"/>
          </g>
        </g>
      </g>
      <g transform="translate(132 116)">
        <g className="wb-joint" style={{...smoothStyle,transform:`rotate(${pose.la}deg)`,transformOrigin:'0 0'}}>
          <path d="M0 0Q-9 12 -10 28" fill="none" stroke="var(--wb-outline)" strokeWidth="19" strokeLinecap="round"/>
          <path d="M0 0Q-9 12 -10 28" fill="none" stroke="url(#wb-skin)" strokeWidth="15" strokeLinecap="round"/>
          <circle cx="-10" cy="28" r="7.5" fill="url(#wb-skin)" stroke="var(--wb-outline)" strokeWidth="1.5"/>
          <g transform="translate(-10 28)">
            <g className="wb-joint" style={{...smoothStyle,transform:`rotate(${pose.le}deg)`,transformOrigin:'0 0'}}>
              <path d="M0 0Q-2 14 -7 32" fill="none" stroke="var(--wb-outline)" strokeWidth="15" strokeLinecap="round"/>
              <path d="M0 0Q-2 14 -7 32" fill="none" stroke="url(#wb-skin)" strokeWidth="11" strokeLinecap="round"/>
              <path d="M-7 30Q-17 36 -12 43Q-4 47 1 37" fill="url(#wb-skin)" stroke="var(--wb-outline)" strokeWidth="1.4"/>
            </g>
          </g>
        </g>
      </g>
      <g transform="translate(188 116)">
        <g className="wb-joint" style={{...smoothStyle,transform:`rotate(${pose.ra}deg)`,transformOrigin:'0 0'}}>
          <path d="M0 0Q9 12 10 28" fill="none" stroke="var(--wb-outline)" strokeWidth="19" strokeLinecap="round"/>
          <path d="M0 0Q9 12 10 28" fill="none" stroke="url(#wb-skin)" strokeWidth="15" strokeLinecap="round"/>
          <circle cx="10" cy="28" r="7.5" fill="url(#wb-skin)" stroke="var(--wb-outline)" strokeWidth="1.5"/>
          <g transform="translate(10 28)">
            <g className="wb-joint" style={{...smoothStyle,transform:`rotate(${pose.re}deg)`,transformOrigin:'0 0'}}>
              <path d="M0 0Q2 14 7 32" fill="none" stroke="var(--wb-outline)" strokeWidth="15" strokeLinecap="round"/>
              <path d="M0 0Q2 14 7 32" fill="none" stroke="url(#wb-skin)" strokeWidth="11" strokeLinecap="round"/>
              <path d="M7 30Q17 36 12 43Q4 47 -1 37" fill="url(#wb-skin)" stroke="var(--wb-outline)" strokeWidth="1.4"/>
            </g>
          </g>
        </g>
      </g>
      <g transform="translate(145 174)">
        <g transform={`translate(0 ${-pose.llift})`}>
          <g className="wb-joint" style={{...smoothStyle,transform:`rotate(${pose.ll}deg)`,transformOrigin:'0 0'}}>
            <path d="M0 0Q-2 17 -4 34" fill="none" stroke="var(--wb-outline)" strokeWidth="23" strokeLinecap="round"/>
            <path d="M0 0Q-2 17 -4 34" fill="none" stroke="url(#wb-pants)" strokeWidth="19" strokeLinecap="round"/>
            <circle cx="-4" cy="34" r="9" fill="url(#wb-pants)" stroke="var(--wb-outline)" strokeWidth="1.5"/>
            <g transform="translate(-4 34)">
              <g className="wb-joint" style={{...smoothStyle,transform:`rotate(${pose.lk}deg)`,transformOrigin:'0 0'}}>
                <path d="M0 0L-4 30" fill="none" stroke="var(--wb-outline)" strokeWidth="19" strokeLinecap="round"/>
                <path d="M0 0L-4 30" fill="none" stroke="url(#wb-pants)" strokeWidth="15" strokeLinecap="round"/>
                <path d="M-4 29Q-7 39 -19 40L-30 40Q-34 34 -25 30L-7 25" fill="#f0eee9" stroke="var(--wb-outline)" strokeWidth="2" strokeLinejoin="round"/>
                <path d="M-26 34L-10 33" stroke="#d7dce2" strokeWidth="2" strokeLinecap="round"/>
              </g>
            </g>
          </g>
        </g>
      </g>
      <g transform="translate(175 174)">
        <g transform={`translate(0 ${-pose.rlift})`}>
          <g className="wb-joint" style={{...smoothStyle,transform:`rotate(${pose.rl}deg)`,transformOrigin:'0 0'}}>
            <path d="M0 0Q2 17 4 34" fill="none" stroke="var(--wb-outline)" strokeWidth="23" strokeLinecap="round"/>
            <path d="M0 0Q2 17 4 34" fill="none" stroke="url(#wb-pants)" strokeWidth="19" strokeLinecap="round"/>
            <circle cx="4" cy="34" r="9" fill="url(#wb-pants)" stroke="var(--wb-outline)" strokeWidth="1.5"/>
            <g transform="translate(4 34)">
              <g className="wb-joint" style={{...smoothStyle,transform:`rotate(${pose.rk}deg)`,transformOrigin:'0 0'}}>
                <path d="M0 0L4 30" fill="none" stroke="var(--wb-outline)" strokeWidth="19" strokeLinecap="round"/>
                <path d="M0 0L4 30" fill="none" stroke="url(#wb-pants)" strokeWidth="15" strokeLinecap="round"/>
                <path d="M4 29Q7 39 19 40L30 40Q34 34 25 30L7 25" fill="#f0eee9" stroke="var(--wb-outline)" strokeWidth="2" strokeLinejoin="round"/>
                <path d="M26 34L10 33" stroke="#d7dce2" strokeWidth="2" strokeLinecap="round"/>
              </g>
            </g>
          </g>
        </g>
      </g>
      <path d="M153 103V115H167V103" fill="url(#wb-skin)" stroke="var(--wb-outline)" strokeWidth="1.5"/>
      <g transform="translate(160 62)">
        <g className="wb-joint" style={{...smoothStyle,transform:`rotate(${pose.head}deg)`,transformOrigin:'0 0'}}>
          <g transform="translate(-160 -62)">
            <path d="M135 59Q135 29 160 29Q185 29 185 59L181 78Q174 94 160 94Q146 94 139 78Z" fill="url(#wb-skin)" stroke="var(--wb-outline)" strokeWidth="2"/>
            <path d="M134 59Q130 30 151 23Q177 15 188 41Q191 51 185 61Q180 49 171 44Q156 53 136 49Z" fill="#493b39" stroke="#342d31" strokeWidth="2" strokeLinejoin="round"/>
            <path d="M146 64Q151 60 156 64M165 64Q170 60 175 64" fill="none" stroke="#493b39" strokeWidth="2.4" strokeLinecap="round"/>
            <path d="M157 75Q160 78 163 75M153 83Q160 88 167 83" fill="none" stroke="#a9675c" strokeWidth="1.8" strokeLinecap="round"/>
            <path d="M132 60Q126 59 129 70Q132 76 138 72M188 60Q194 59 191 70Q188 76 182 72" fill="url(#wb-skin)" stroke="var(--wb-outline)" strokeWidth="1.5"/>
          </g>
        </g>
      </g>
    </g>
  </svg>;
}
function Breath({phase,progress}:{phase:Phase;progress:number}) {
  const t=clamp(progress/100), inhale=phase.kind==='inhale', exhale=phase.kind==='exhale';
  const scale=inhale ? .78 + .42 * t : exhale ? 1.2 - .42 * t : phase.title === 'Settle' ? .82 : .9;
  const style={'--orb-scale':scale,'--ring-scale':.9+(scale-.78)*.78} as CSSProperties;
  const label=inhale?'Breathe in':exhale?'Breathe out':phase.title==='Finish'?'Rest':'Settle';
  return <div className="wb-breath-scene" style={style} aria-label={label}>
    <div className="wb-breath-aura"/><div className="wb-breath-ring wb-ring-outer"/><div className="wb-breath-ring wb-ring-middle"/>
    <div className="wb-breath-orb"><span>{label}</span><i/></div><div className="wb-breath-orbit"/><small>FOLLOW THE GENTLE RHYTHM</small>
  </div>;
}

function Sense({step,progress}:{step:number;progress:number}) {
  const t=clamp(progress/100), glance=Math.sin(t*Math.PI*4);
  const name=['SIGHT','HEARING','TOUCH','SMELL','TASTE'][step]??'SIGHT';
  return <div className={'wb-sense-scene wb-sense-'+name.toLowerCase()} aria-label={name+' sensory guide'}>
    {step===0&&<svg viewBox="0 0 260 180" role="img" aria-label="Eye looking gently from side to side"><path d="M32 90Q130 13 228 90Q130 167 32 90Z" fill="#fff9f1" stroke="#9d7169" strokeWidth="5"/><ellipse cx={130+glance*35} cy="90" rx="35" ry="42" fill="#77a9a4" stroke="#3e6667" strokeWidth="4"/><circle cx={130+glance*35} cy="90" r="19" fill="#263b49"/><circle cx={138+glance*35} cy="77" r="8" fill="#fff"/><path d="M36 90Q130 21 224 90" fill="none" stroke="#5d4748" strokeWidth="7" strokeLinecap="round"/><path d="M90 37Q130 15 170 37" fill="none" stroke="#8b5e55" strokeWidth="5" strokeLinecap="round"/></svg>}
    {step===1&&<svg viewBox="0 0 260 180" role="img" aria-label="Ear with listening waves"><path d="M135 25Q82 18 76 70Q67 112 99 147Q119 168 143 145Q157 132 151 112Q145 97 130 99Q118 99 119 82Q120 66 138 69Q160 71 161 94" fill="none" stroke="#c98768" strokeWidth="17" strokeLinecap="round"/><path d="M136 46Q103 42 99 76Q96 99 116 119Q127 130 137 118" fill="none" stroke="#f2c8a6" strokeWidth="9" strokeLinecap="round"/><path d="M174 52Q205 90 174 128M192 34Q238 90 192 146M155 68Q174 90 155 112" fill="none" stroke="var(--wb-accent)" strokeWidth="4" strokeLinecap="round" opacity={.35+.65*t}/></svg>}
    {step===2&&<svg viewBox="0 0 260 180" role="img" aria-label="Hand noticing texture and touch"><path d="M91 146Q77 139 79 119L83 74Q84 61 94 62Q104 63 104 76L103 105L107 49Q108 36 119 37Q131 38 129 52L126 101L134 57Q137 44 148 47Q160 50 156 64L147 108L163 78Q170 67 180 74Q190 81 183 94L163 136Q149 160 121 158Z" fill="#eebd9c" stroke="#9d7169" strokeWidth="4" strokeLinejoin="round"/><path d="M40 104Q26 90 40 76M29 122Q8 100 27 81M206 110Q225 94 211 78" fill="none" stroke="var(--wb-accent)" strokeWidth="3" strokeLinecap="round" opacity={.4+.6*t}/><circle cx="132" cy="126" r={8+7*t} fill="none" stroke="var(--wb-accent)" strokeWidth="3" opacity={1-t*.45}/></svg>}
    {step===3&&<svg viewBox="0 0 260 180" role="img" aria-label="Nose noticing the air"><path d="M122 27Q118 70 102 108Q94 128 111 135Q128 143 147 130" fill="none" stroke="#b87963" strokeWidth="16" strokeLinecap="round"/><path d="M124 30Q122 75 108 108Q103 122 116 126" fill="none" stroke="#f1c6a7" strokeWidth="8" strokeLinecap="round"/><path d="M158 51C183 35 194 53 181 68C168 83 195 94 213 78M166 106C191 92 205 108 192 124" fill="none" stroke="var(--wb-accent)" strokeWidth="4" strokeLinecap="round" opacity={.35+.65*t}/><path d="M93 151Q128 162 159 151" fill="none" stroke="#d5a17f" strokeWidth="3" strokeLinecap="round"/></svg>}
    {step===4&&<svg viewBox="0 0 260 180" role="img" aria-label="Mouth and tongue noticing taste"><path d="M48 79Q130 22 212 79Q190 144 130 145Q70 144 48 79Z" fill="#a9585d" stroke="#75434b" strokeWidth="4"/><path d="M59 82Q130 48 201 82Q184 111 130 111Q76 111 59 82Z" fill="#fff2e8"/><path d="M82 113Q130 96 178 113Q164 151 130 153Q96 151 82 113Z" fill="#e98e91" stroke="#a9585d" strokeWidth="3"/><path d="M130 118V144" stroke="#c96e7a" strokeWidth="2"/><path d="M92 36L82 24M130 30V16M168 36L178 24" stroke="var(--wb-accent)" strokeWidth="3" strokeLinecap="round" opacity={.4+.6*t}/></svg>}
    <span className="wb-sense-label">{name}</span>
    <small>{['LOOK AROUND SLOWLY','NOTICE SOUNDS NEAR AND FAR','NOTICE CONTACT AND TEXTURE','NOTICE THE AIR AROUND YOU','NOTICE A LINGERING TASTE'][step]??'NOTICE WITHOUT RUSHING'}</small>
  </div>;
}

function ScreenReset({step,progress}:{step:number;progress:number}) {
  if(step===0)return <Sense step={0} progress={progress}/>;
  if(step===1)return <div className="wb-person-scene"><Person pose={poseFor('desk-reset',step,progress/100)} label="Person loosening shoulders and hands"/><small>STAND · ROLL · LOOSEN</small></div>;
  if(step===2)return <div className="wb-hydration-scene"><div className="wb-glass"><span style={{height:(74-58*clamp(progress/100))+'%'}}/><i/></div><b>TAKE A WATER BREAK</b><small>IF YOU HAVE WATER NEARBY</small></div>;
  return <div className="wb-person-scene"><Person pose={poseFor('desk-reset',step,progress/100)} label="Person pausing to choose their next step"/><small>PAUSE · CHOOSE YOUR NEXT STEP</small></div>;
}

function WalkLandscape({progress,paused}:{progress:number;paused:boolean}) {
  const t=clamp(progress/100);
  const drift=Math.sin(t*Math.PI*2)*9;
  const sway=Math.sin(t*Math.PI*4)*5;
  const movingStyle:CSSProperties={transition:paused?'none':'transform 260ms ease-out'};
  return <svg className={'wb-walk-environment'+(paused?' is-paused':'')} viewBox="0 0 520 320" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="wb-walk-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#b9dce9"/><stop offset="1" stopColor="#e5efd9"/></linearGradient>
      <linearGradient id="wb-walk-path" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d9c9a8"/><stop offset="1" stopColor="#b9a98e"/></linearGradient>
    </defs>
    <rect width="520" height="320" fill="url(#wb-walk-sky)"/>
    <circle cx="408" cy="66" r="27" fill="#f6d58f" opacity=".95"/>
    <circle cx="408" cy="66" r="43" fill="#f6d58f" opacity=".18"/>
    <g fill="#fff" opacity=".72"><path d="M74 72c-2-14 18-22 30-12 8-20 39-15 40 7 18 0 22 25 2 28H91C75 95 65 84 74 72Z"/><path d="M300 48c-1-10 13-16 21-8 6-14 27-10 28 5 13 0 16 18 1 20h-40c-12 0-18-9-10-17Z" opacity=".7"/></g>
    <path d="M0 192Q92 116 180 173T350 164T520 146V320H0Z" fill="#a8cba7"/>
    <path d="M0 218Q92 159 191 202T380 190T520 179V320H0Z" fill="#78ad83"/>
    <path d="M0 244Q110 196 205 230T410 216T520 207V320H0Z" fill="#5c986f"/>
    <path d="M165 320Q203 268 224 230Q244 204 263 230Q286 270 334 320Z" fill="url(#wb-walk-path)" opacity=".96"/>
    <path d="M238 320Q249 271 255 231" stroke="#f1e4c8" strokeWidth="3" strokeDasharray="9 11" opacity=".7" fill="none"/>
    <g style={{...movingStyle,transform:'translateX('+drift+'px)'}}>
      <g transform="translate(82 190)"><path d="M0 44V-10" stroke="#876c50" strokeWidth="9" strokeLinecap="round"/><circle cx="0" cy="-28" r="28" fill="#5c936c"/><circle cx="-18" cy="-12" r="18" fill="#75a980"/><circle cx="17" cy="-12" r="19" fill="#6b9f77"/><circle cx="-9" cy="-41" r="15" fill="#83b38a"/></g>
      <g transform="translate(462 184) scale(.78)"><path d="M0 48V-12" stroke="#876c50" strokeWidth="10" strokeLinecap="round"/><circle cx="0" cy="-31" r="31" fill="#4f8864"/><circle cx="-19" cy="-14" r="20" fill="#73a77a"/><circle cx="20" cy="-12" r="19" fill="#60986e"/></g>
    </g>
    <g style={{...movingStyle,transform:'translateX('+(-drift*1.7)+'px)'}}>
      <path d="M0 272Q54 248 107 269T214 265T320 271T430 260T520 270V320H0Z" fill="#4e8d67" opacity=".72"/>
      <g transform={'translate('+(220+sway)+' 267)'} fill="#f3d18c"><path d="M0 0V-22M0 -12L-9 -19M0 -12L9 -19" stroke="#f3d18c" strokeWidth="2" fill="none"/><circle cy="-24" r="5"/><circle cx="-7" cy="-19" r="4"/><circle cx="7" cy="-19" r="4"/><circle cy="-14" r="4"/><circle cy="-19" r="3" fill="#9a744a"/></g>
      <g transform={'translate('+(372-sway)+' 281)'} fill="#f4e2a2"><path d="M0 0V-19" stroke="#e7d39b" strokeWidth="2" fill="none"/><circle cy="-21" r="4"/><circle cx="-6" cy="-17" r="3"/><circle cx="6" cy="-17" r="3"/><circle cy="-12" r="3"/></g>
    </g>
  </svg>;
}
function MovementBackdrop({activityId,progress,paused}:{activityId:string;progress:number;paused:boolean}) {
  const drift=Math.sin(clamp(progress/100)*Math.PI*2)*5;
  const style:CSSProperties={transition:paused?'none':'transform 260ms ease-out',transform:'translateX('+drift+'px)'};
  return <svg className={'wb-movement-backdrop wb-backdrop-'+activityId} viewBox="0 0 520 320" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    {activityId==='desk-stretch'&&<><rect x="42" y="36" width="112" height="102" rx="12" fill="#c8e0e7" opacity=".52"/><path d="M98 36V138M42 87H154" stroke="#fff" strokeWidth="7" opacity=".78"/><circle cx="126" cy="62" r="13" fill="#f3d18d"/><path d="M0 260Q120 242 250 261T520 252V320H0Z" fill="#a8c5b0" opacity=".24"/><g transform="translate(405 230)"><path d="M0 45V-15" stroke="#8d765b" strokeWidth="8" strokeLinecap="round"/><path d="M0 3Q-44 -20 -35 -45Q-5 -40 0 3M0 -7Q32 -48 48 -27Q37 2 0 -7M0 20Q-34 0 -48 15Q-30 39 0 20" fill="#78a984"/></g></>}
    {activityId==='morning-flow'&&<><circle cx="420" cy="72" r="36" fill="#f4d28e" opacity=".9"/><circle cx="420" cy="72" r="56" fill="#f4d28e" opacity=".15"/><path d="M0 222Q110 152 220 210T520 195V320H0Z" fill="#a7c9a7" opacity=".55"/><path d="M0 252Q150 195 280 246T520 225V320H0Z" fill="#7eaf87" opacity=".48"/><path d="M0 286Q150 247 300 280T520 265" fill="none" stroke="#f5f0df" strokeWidth="3" opacity=".6"/></>}
    {activityId==='march-break'&&<><g style={style} fill="none" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round" opacity=".32"><path d="M75 94Q122 28 176 72" strokeDasharray="7 11"/><path d="M344 100Q405 28 460 88" strokeDasharray="7 11"/><path d="M55 210Q92 177 126 202" strokeDasharray="4 9"/></g><g fill="#f1c979" opacity=".8"><path d="M96 150l5 12 12 5-12 5-5 12-5-12-12-5 12-5Z"/><path d="M434 177l4 9 9 4-9 4-4 9-4-9-9-4 9-4Z"/></g></>}
    {activityId==='balance-break'&&<><ellipse cx="260" cy="254" rx="172" ry="29" fill="none" stroke="var(--accent)" strokeWidth="2" opacity=".18"/><ellipse cx="260" cy="254" rx="126" ry="18" fill="none" stroke="var(--accent)" strokeWidth="2" opacity=".16"/><path d="M0 282Q130 263 260 282T520 278" stroke="#8eb59a" strokeWidth="3" fill="none" opacity=".35"/><circle cx="260" cy="76" r="45" fill="var(--accent)" opacity=".06"/></>}
  </svg>;
}
export default function WellbeingVisual({activityId,phase,paused}:Props) {
  const [reducedMotion,setReducedMotion]=useState(()=>typeof window!=='undefined'&&Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches));
  useEffect(()=>{
    const media=window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if(!media)return;
    const update=()=>setReducedMotion(media.matches);
    update();
    media.addEventListener('change',update);
    return ()=>media.removeEventListener('change',update);
  },[]);
  const step=phase.index, visualProgress=reducedMotion?25:phase.progress;
  const t=clamp(visualProgress/100), pose=poseFor(activityId,step,t);
  const pausedClass=paused?' is-paused':'';
  if(activityId==='box-breathing')return <div className={'wellbeing-activity-visual wellbeing-visual wb-visual-engine'+pausedClass}><Breath phase={phase} progress={reducedMotion?(phase.kind==='inhale'?100:phase.kind==='exhale'?0:0):phase.progress}/></div>;
  if(activityId==='grounding-5')return <div className={'wellbeing-activity-visual wellbeing-visual wb-visual-engine'+pausedClass}><Sense step={step} progress={visualProgress}/></div>;
  if(activityId==='desk-reset')return <div className={'wellbeing-activity-visual wellbeing-visual wb-visual-engine'+pausedClass}><ScreenReset step={step} progress={visualProgress}/></div>;
  const captions:Record<string,string[]> = {
    'desk-stretch':['SLOW SHOULDER ROLLS','GENTLE NECK TILTS','REACH FORWARD','RESET YOUR POSTURE'],
    'morning-flow':['REACH UP · LOWER SLOWLY','LEAN SIDE TO SIDE','HINGE FORWARD COMFORTABLY','RISE AND STAND TALL'],
    'march-break':['MARCH ON THE SPOT','ADD SLOW ARM CIRCLES','CONTROLLED HALF-SQUATS','SLOW STANDING BALANCE'],
    'balance-break':['FIND A COMFORTABLE BASE','SHIFT WEIGHT SIDE TO SIDE','BALANCE WITH SUPPORT IF NEEDED','RETURN TO BOTH FEET'],
    'walk-reset':['WALK AT AN EASY PACE','LOOK AND LISTEN AROUND YOU','KEEP A COMFORTABLE BREATH','FINISH YOUR WALK DELIBERATELY'],
  };
  const walking=activityId==='walk-reset';
  const label=walking&&(step===0||step===3)?'Person walking with alternating arms and legs':activityId==='march-break'&&step===0?'Person marching in place':activityId==='balance-break'&&step===2?'Person balancing on one leg':'Person demonstrating a gentle wellbeing movement';
  return <div className={'wellbeing-activity-visual wellbeing-visual wb-visual-engine '+(walking?'wb-walk-scene':'wb-person-scene')+pausedClass}>
    {walking&&<WalkLandscape progress={reducedMotion?25:phase.progress} paused={paused||reducedMotion}/>}
    {!walking&&<MovementBackdrop activityId={activityId} progress={reducedMotion?25:phase.progress} paused={paused||reducedMotion}/>}
    {activityId==='balance-break'&&<div className="wb-balance-guide" aria-hidden="true"><i/><span/></div>}
    <Person pose={pose} label={label}/>
    <small>{captions[activityId]?.[step]??'MOVE GENTLY · AT YOUR OWN PACE'}</small>
  </div>;
}
