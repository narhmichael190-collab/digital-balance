import './NeckShoulderVisual.css';

const SKIN='#c98e6b', HAIR='#3b2a2e', PANTS='#4a5378';
const CUES=['Roll back, then forward','Ear toward shoulder, then switch','Reach long, round the upper back','Sit tall and breathe'];
const limb=(d:string,color:string,w:number)=><path d={d} fill="none" stroke={color} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round"/>;

function Head({side=false}:{side?:boolean}){
  return <g>
    <ellipse cx="200" cy="86" rx="33" ry="38" fill={SKIN}/>
    <path d="M166 86C160 30 240 30 234 86C224 66 214 58 202 55C192 70 178 72 166 86Z" fill={HAIR}/>
    <circle cx={side?176:200} cy="38" r="15" fill={HAIR}/>
    {side
      ? <g>{limb('M216 84q6 4 11 0',HAIR,3)}{limb('M214 104q8 4 14-1',HAIR,3)}</g>
      : <g>{limb('M182 86q6 5 12 0M206 86q6 5 12 0',HAIR,3)}{limb('M190 105q10 8 20 0',HAIR,3)}</g>}
  </g>;
}

export default function NeckShoulderVisual({step,seconds}:{step:number;seconds:number}){
  // Pose comes from the session clock, so pausing the timer freezes the figure.
  const wave=(period:number)=>Math.sin(seconds*2*Math.PI/period);
  const roll=seconds*2*Math.PI/4;
  const dx=step===0?Math.cos(roll)*7:0;
  const dy=step===0?Math.sin(roll)*14:step===3?wave(6)*3:0;
  const tilt=step===1?wave(10)*18:0;
  const reach=step===2?(1-Math.cos(seconds*2*Math.PI/8))/2:0;
  const s=Math.min(step,3);
  return <figure className="wbn">
    <svg viewBox="0 0 400 320" role="img" aria-label={CUES[s]}>
      <circle cx="200" cy="160" r="142" className="wbn-halo"/>
      <ellipse cx="200" cy="300" rx="130" ry="10" className="wbn-shadow"/>
      {s===2 ? <g>
        {limb('M128 150V296M128 250H215','var(--muted)',10)}
        {limb('M180 244H262V294',PANTS,30)}
        {limb(`M180 236Q${170-reach*30} 180 ${192+reach*8} 138`,'var(--accent)',52)}
        <g transform={`translate(${reach*12} ${reach*16}) rotate(${reach*14} 200 120)`}><Head side/></g>
        {limb(`M${195+reach*8} 148Q${235+reach*20} ${182-reach*25} ${262+reach*55} ${170-reach*14}`,SKIN,19)}
        <ellipse cx={266+reach*55} cy={170-reach*14} rx="12" ry="9" fill={SKIN}/>
        <ellipse cx="270" cy="298" rx="22" ry="9" fill={HAIR}/>
        {limb(`M${195+reach*8} 148L${222+reach*16} ${166-reach*14}`,'var(--accent)',27)}
        <path d="M282 112h52m-12-10 12 10-12 10" className="wbn-arrow"/>
        <path d={`M146 214Q122 168 164 126`} className="wbn-focus"/>
      </g> : <g>
        <rect x="132" y="120" width="136" height="140" rx="30" fill="var(--text)" opacity=".2"/>
        {limb('M128 262L122 300M272 262L278 300','var(--muted)',8)}
        <rect x="112" y="248" width="176" height="18" rx="9" fill="var(--muted)"/>
        {limb('M168 268L164 298M232 268L236 298',PANTS,28)}
        <ellipse cx="158" cy="303" rx="23" ry="10" fill={HAIR}/><ellipse cx="242" cy="303" rx="23" ry="10" fill={HAIR}/>
        <path d={`M${152-dx} ${166+dy}C${150-dx} ${140+dy} 172 132 186 132H214C228 132 ${250+dx} ${140+dy} ${248+dx} ${166+dy}C236 196 232 220 236 246Q200 260 164 246C168 220 164 196 ${152-dx} ${166+dy}Z`} fill="var(--accent)"/>
        <path d="M186 132Q200 152 214 132Z" fill={SKIN}/>
        {limb('M178 246L162 264M222 246L238 264',PANTS,36)}
        {[-1,1].map(m=>{
          const x=(n:number)=>200+m*n, sx=x(46+dx), sy=160+dy, ex=x(62+dx/2), ey=208+dy/2;
          return <g key={m}>
            {limb(`M${sx} ${sy}L${ex} ${ey}L${x(34)} 246`,SKIN,18)}
            {limb(`M${sx} ${sy}L${(sx+ex)/2} ${(sy+ey)/2}`,'var(--accent)',29)}
            <ellipse cx={x(31)} cy="250" rx="13" ry="9" fill={SKIN}/>
          </g>;
        })}
        <g transform={`rotate(${tilt} 200 136)`}>{limb('M200 112V136',SKIN,22)}<circle cx="167" cy="90" r="7" fill={SKIN}/><circle cx="233" cy="90" r="7" fill={SKIN}/><Head/></g>
        {s===0&&<g>
          <path d={`M${146-dx} ${150+dy}Q${156-dx} ${134+dy} 176 ${133+dy/2}M${254+dx} ${150+dy}Q${244+dx} ${134+dy} 224 ${133+dy/2}`} className="wbn-focus"/>
          <path d="M112 172a30 30 0 1 1 24-42m1-16v17h-17" className="wbn-arrow"/>
          <path d="M288 172a30 30 0 1 0-24-42m-1-16v17h17" className="wbn-arrow"/>
        </g>}
        {s===1&&<g>
          <path d="M146 62Q158 30 188 24m-13-6 13 6-9 11M254 62Q242 30 212 24m13-6-13 6 9 11" className="wbn-arrow"/>
          <path d={tilt>0?'M182 118Q174 134 156 144':'M218 118Q226 134 244 144'} className="wbn-focus"/>
        </g>}
        {s===3&&<path d="M200 232V170m-12 12 12-14 12 14" className="wbn-arrow"/>}
      </g>}
    </svg>
    <figcaption>{CUES[s]}</figcaption>
  </figure>;
}
