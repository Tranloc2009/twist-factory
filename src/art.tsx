
import React from 'react';
import {Video} from 'remotion';
import {castLibrary,locationsLibrary,palettes} from './assets.ts';
import {actorPoseAt,flickerLevel,hashSeed} from './cinematics.ts';
import type {ResolvedLighting} from './cinematics.ts';
import {spriteFrame} from './visuals.ts';
import type {Actor,CharacterVisual,LayerPart,Prop,Shot,Story} from './schema.ts';
export const clamp=(n:number)=>Math.max(0,Math.min(1,n));
const positions=[-110,-12,88,184,286,390,477,565];
type Palette = typeof palettes[keyof typeof palettes];

export function SetArt({shot,p,offset,t}:{shot:Shot;p:Palette;offset:number;t:number}) {
  const location=locationsLibrary[shot.location];
  const {kind,accent}=location;
  const day=shot.light==='day'||shot.light==='window';
  return <>
    <defs>
      <linearGradient id="sky" x2="0" y2="1"><stop stopColor={day?'#655270':p.shadow}/><stop offset="1" stopColor={p.air}/></linearGradient>
      <linearGradient id="ground" x2="0" y2="1"><stop stopColor={p.floor}/><stop offset="1" stopColor={p.ink}/></linearGradient>
      <linearGradient id="glass" x2="0" y2="1"><stop stopColor={accent} stopOpacity=".75"/><stop offset="1" stopColor="#40536f"/></linearGradient>
      <radialGradient id="pool"><stop stopColor={accent} stopOpacity=".45"/><stop offset="1" stopColor={accent} stopOpacity="0"/></radialGradient>
      <radialGradient id="vignette"><stop offset=".34" stopColor="#11152b" stopOpacity="0"/><stop offset="1" stopColor="#080a16" stopOpacity=".72"/></radialGradient>
    </defs>
    <rect x="-420" y="-420" width="1380" height="1600" fill="url(#sky)"/>
    <g transform={'translate('+offset*.35+' 0)'}>
      <path d="M-300 162H850V418H-300Z" fill={p.ink} opacity=".33"/>
      <path d="M-300 160H850M-300 178H850M-300 384H850" stroke={accent} opacity=".17" strokeWidth="2"/>
      {kind==='exterior'||kind==='station' ? <>
        <circle cx="418" cy="238" r="59" fill={accent} opacity=".25"/>
        {positions.map((x,i)=><g key={x} transform={'translate('+x+' 0)'} opacity={.45+i%3*.16}>
          <path d={'M0 511V'+(282+i%4*33)+'H74V511Z'} fill={p.ink}/>
          {[0,1,2,3,4].map(j=><path key={j} d={'M12 '+(421+j*12)+'h4m9 0h6m11 0h4m9 0h7'} stroke={accent} strokeWidth="4" opacity={j%3===0?.6:.25}/>)}
        </g>)}
        <path d="M-290 239L625 185L801 211L-290 271Z" fill={p.ink}/>
        <path d="M-60 257L650 208M73 240V516M480 215V516" stroke={accent} strokeWidth="4" opacity=".53"/>
      </> : kind==='control' ? <>
        {[0,1,2,3,4,5].map(i=><g key={i} transform={'translate('+(-110+(i%3)*256)+' '+(214+Math.floor(i/3)*147)+')'}>
          <rect width="231" height="128" rx="6" fill={p.ink} stroke="#426467" strokeWidth="4"/>
          <rect x="8" y="8" width="215" height="111" rx="3" fill="url(#glass)" opacity=".51"/>
          <path d="M16 28H215M16 54H215M16 84H215M84 12V115M155 12V115" opacity=".18" stroke={accent}/>
          <circle cx="20" cy="20" r="4" fill="#f38783" opacity={Math.sin(t*4+i)>0?.9:.4}/>
          <text x="34" y="24" fill={accent} fontSize="11" fontFamily="Arial">CAM 0{i+1}</text>
          <path d="M15 110L98 54L151 79L211 37" stroke={accent} strokeWidth="3" fill="none" opacity=".5"/>
        </g>)}
        <path d="M-280 514L721 505L810 591L-400 588Z" fill={p.ink} stroke="#52727d"/>
      </> : <>
        <path d="M-300 43L265 182L850 42V121L265 233L-300 133Z" fill={p.ink} opacity=".88"/>
        <path d="M-300 92L265 202L850 90" fill="none" stroke={accent} strokeWidth="3" opacity=".38"/>
        <path d="M-290 681L265 443L810 675V247L265 251L-290 231Z" fill={p.ink} opacity=".51"/>
        {positions.map((x,i)=><g key={x} transform={'translate('+x+' '+(i%2*26)+')'}>
          <rect x="1" y="276" width="76" height={kind==='room'?149:247} fill={p.ink} stroke={p.floor} strokeWidth="7"/>
          <rect x="10" y="291" width="57" height={kind==='room'?106:81} fill="url(#glass)" opacity={i%3===1?.75:.35}/>
          <path d="M38 291V372M10 334H67" stroke={p.ink} strokeWidth="3"/>
          <path d="M13 369l38-77m-29 77 38-77" opacity=".2" stroke={accent} strokeWidth="3"/>
          {kind!=='room'&&<path d="M54 418h10" stroke={accent} strokeWidth="4" opacity=".7"/>}
        </g>)}
        {kind==='stairs'&&Array.from({length:9},(_,i)=><path key={i} d={'M'+(113+i*22)+' '+(505-i*17)+'H'+(675-i*42)} stroke={accent} strokeWidth="4" opacity=".45"/>)}
        {shot.location==='bedroom'&&<path d="M351 456h159l71 99H318Z" fill="#66608c" stroke={p.ink} strokeWidth="8"/>}
        {shot.location==='warehouse'&&<path d="M342 426h98v99h-98zM451 391h88v141h-88z" fill="#835769" stroke={p.ink} strokeWidth="8"/>}
      </>}
      <rect x="178" y="216" width="184" height="27" rx="3" fill={p.ink} stroke={accent} strokeOpacity=".35"/>
      <text x="270" y="234" textAnchor="middle" fill={accent} fontFamily="Arial" fontSize="11" letterSpacing="1.3">{location.label}</text>
    </g>
    <path d="M-410 508L270 490L930 518V1250H-410Z" fill="url(#ground)"/>
    <g opacity=".24" stroke={accent} fill="none" transform={'translate('+offset*.65+' 0)'}>
      {[-524,-332,-165,18,204,350,521,711,900].map(x=><path key={x} d={'M270 487L'+x+' 1100'}/>)}
      {[521,543,574,618,683,773,895].map(y=><path key={y} d={'M-400 '+y+'H930'}/>)}
    </g>
    <g opacity={shot.light==='flicker'?.54+Math.abs(Math.sin(t*12))*.23:.67}>
      <ellipse cx="302" cy="570" rx="304" ry="218" fill="url(#pool)"/>
      <path d="M292 270L159 645H535L374 270Z" fill={accent} opacity={shot.light==='window'?.14:.055}/>
      <path d="M165 197h224" stroke={accent} strokeWidth="5" opacity=".76"/>
      <path d="M200 199h156" stroke="#fff8de" strokeWidth="2" opacity=".85"/>
    </g>
    {kind==='station'&&<path d="M311 517H488L460 542H303ZM325 541V562M453 541V562" fill={p.ink} stroke={accent} strokeOpacity=".7" strokeWidth="5"/>}
  </>;
}

export function PropArt({prop,t,opens}:{prop:Prop;t:number;opens:number}) {
  const {x,y,id,label}=prop;
  const metal='#829db1', ink='#11182c', screen='#67dacb', paper='#f0bf88';
  const wrap=(line:string)=>{
    const rows:string[]=[];
    const max=id==='phone'?18:21;
    for(const word of line.split(' ')){
      const last=rows.at(-1);
      if(last&&(last.length+word.length+1)<=max)rows[rows.length-1]=last+' '+word;
      else rows.push(word);
    }
    return rows;
  };
  const lines=label?.split('\n').flatMap(wrap)??[];
  const led=.6+.4*Math.sin(t*4)**2;
  let drawing: React.ReactNode;
  switch(id){
    case 'door': drawing=<><rect x="-62" y="-201" width="124" height="291" rx="5" fill={ink} stroke={metal} strokeWidth="5"/><path d="M-51 -188H52V83H-51Z" fill="#72cbb9" opacity={opens*.6}/><g transform={'scale('+(1-opens*.83)+' 1)'}><rect x="-51" y="-188" width="103" height="270" fill="#303f58" stroke="#659084" strokeWidth="2"/><path d="M-42 -174H42V61H-42Z" fill="none" stroke={metal} opacity=".3"/><path d="M21 4H41" stroke={paper} strokeWidth="6" strokeLinecap="round"/></g></>;break;
    case 'phone': drawing=<><rect x="-55" y="-88" width="110" height="174" rx="14" fill={ink} stroke={metal} strokeWidth="3"/><rect x="-49" y="-79" width="98" height="152" rx="9" fill="#233f54"/><path d="M-42 -60H40M-42 52H40" stroke={screen} opacity={led}/><circle cy="78" r="3" fill={screen}/><path d="M25 48L-6 22L8 10L-20 -36M-6 22L-25 40" stroke={screen} opacity=".39" fill="none"/><circle cx="-32" cy="-44" r="4" fill={screen} opacity={led}/></>;break;
    case 'clock': drawing=<><circle r="35" fill={ink} stroke={paper} strokeWidth="3"/><path d="M0-25V-31M0 25V31M-25 0H-31M25 0H31M0 0L-11 -20M0 0L15 -12" stroke={paper} strokeWidth="2"/><path d="M0 0V-26" transform={'rotate('+(t*13)+')'} stroke={screen}/></>;break;
    case 'tv': case 'computer': drawing=<><rect x="-84" y="-57" width="168" height="109" rx="7" fill={ink} stroke={metal} strokeWidth="4"/><rect x="-75" y="-48" width="150" height="90" fill="#345766"/><path d="M-72 -29H72M-72 -11H72M-72 7H72M-72 25H72" stroke={screen} opacity=".25"/><path d="M-23 61H23" stroke={metal} strokeWidth="5"/></>;break;
    case 'camera': drawing=<><path d="M-35 -20H22L37 0L22 20H-35Z" fill={ink} stroke={metal} strokeWidth="3"/><circle cx="7" r="12" fill="#514659"/><circle cx="7" r="4" fill="#ff6489" opacity={led}/></>;break;
    case 'box': drawing=<><path d="M-47 -22L-17 -41H53L31 -20Z" fill="#b68b67" stroke={ink} strokeWidth="2"/><path d="M-47 -22H31V31H-47Z" fill="#8d604d" stroke={ink} strokeWidth="2"/><path d="M31 -22L53 -41V10L31 31Z" fill="#674558" stroke={ink} strokeWidth="2"/></>;break;
    case 'letter': case 'photo': drawing=<><rect x="-61" y="-38" width="122" height="76" rx="4" fill={paper} stroke={ink} strokeWidth="3"/><path d="M-57 28L-10 -18L17 12L35 -8L56 28M-54 -21h100" fill="none" stroke={ink} opacity=".34"/></>;break;
    case 'key': drawing=<path d="M-28 -3a12 12 0 1 1 18 10L27 28l8-9-9-6-4 5L-4 -2" fill="none" stroke={paper} strokeWidth="6"/>;
      break;
    case 'mirror': drawing=<><ellipse rx="38" ry="61" fill="#455d75" stroke={paper} strokeWidth="4"/><path d="M-26 16L10-40M-16 27L20-29" stroke="#aabac6" opacity=".43"/></>;break;
    case 'desk': drawing=<path d="M-75 -12H75V5H-75ZM-62 3V55M61 3V55" stroke={metal} strokeWidth="5" fill={ink}/>;
  }
  const labelY=id==='door'?-85:id==='clock'?53:id==='phone'?-22:0;
  return <g transform={'translate('+x+' '+y+')'}>{drawing}{lines.map((line,i)=><text key={i} y={labelY+i*14} textAnchor="middle" fill={id==='letter'||id==='photo'?ink:'#edf4e5'} stroke={id==='letter'||id==='photo'?'none':ink} strokeWidth="2" paintOrder="stroke" fontFamily="Arial" fontSize={id==='phone'?8.5:9} fontWeight="700">{line}</text>)}</g>;
}

export function ActorArt({actor,frame,talk,level,offset}:{actor:Actor;frame:number;talk:boolean;level:number;offset:number}) {
  const person=castLibrary[actor.id], {action,expression}=actor;
  const raw=frame/30;
  const pose=actorPoseAt(actor,frame,talk,level);
  const phone=action==='read-message'||action==='hold-phone';
  const mouth=talk?2+level*15:expression==='surprised'||expression==='alarm'?9:2;
  const ink='#18172a', outline=3.5;
  return <g transform={'translate('+(actor.x+offset+pose.dx)+' 645)'}>
    <ellipse cx={pose.reaction*.2} cy="3" rx="66" ry="13" fill="#090e1a" opacity=".66"/>
    <g transform={'translate(0 '+(pose.bend+pose.bob+pose.reaction)+') rotate('+pose.lean+') scale('+(person.width*pose.dir*pose.turnScale)+' '+person.height+')'} stroke={ink} strokeWidth={outline} strokeLinejoin="round">
      {[1,-1].map(side=><g key={side} transform={'translate('+(side*23)+' -108) rotate('+(side*pose.stride+pose.bend*.77)+')'}>
        <path d="M-15 0H15L13 59L10 104H-13L-14 56Z" fill={side>0?'#293348':'#23293d'}/>
        <path d="M-13 93H12L24 104Q28 112 16 113H-13Z" fill="#151a30"/>
        <path d="M-10 110H20" stroke={person.trim} opacity=".76"/>
      </g>)}
      <path d="M-55 -193Q-53 -220 -28 -224H28Q54 -220 54 -194L44 -108Q1 -92 -44 -107Z" fill={person.clothing}/>
      <path d="M-53 -182L-26 -187L-19 -104L-44 -107Z" fill="#171528" opacity=".32" stroke="none"/>
      <path d="M-24 -220L0 -193L24 -220M0 -192V-109M15 -173H38V-153H15Z" fill="none" stroke={person.trim} strokeWidth="2.6"/>
      {[-1,1].map(side=><g key={side} transform={'translate('+(side*47)+' -199) rotate('+(side>0?pose.arm:pose.armLeft)+')'}>
        <path d="M-12 -10Q3 -15 12 1L11 43Q7 47 -10 47L-15 17Z" fill={person.clothing}/>
        <path d="M-10 44Q0 40 11 45L10 76H-10Z" fill={person.clothing}/>
        <path d="M-9 72Q5 69 11 77L9 91Q0 101 -8 91Z" fill={person.skin}/>
        {side>0&&phone&&<rect x="1" y="64" width="18" height="32" rx="4" fill="#3a777f" stroke={ink} strokeWidth="2"/>}
      </g>)}
      <g transform={'translate('+pose.headLook+' -253) rotate('+pose.headTilt+')'}>
        {['bob','hood'].includes(person.hair)&&<path d="M-54 -28Q-51 -64 0 -66Q51 -63 56 -23L53 52L-53 48Z" fill={person.hairColor}/>}
        <path d="M-14 30H14L19 55Q0 63 -19 54Z" fill={person.skin}/>
        <ellipse cx="-43" cy="5" rx="8" ry="13" fill={person.skin}/>
        <ellipse cx="43" cy="5" rx="8" ry="13" fill={person.skin}/>
        <path d="M-43 -12Q-45 -48 0 -51Q44 -48 43 -12L40 19Q36 46 0 49Q-34 45 -40 19Z" fill={person.skin}/>
        <path d="M-34 -3Q-27 31 -7 44Q-27 41 -37 24L-42 8Z" fill="#623746" opacity=".32" stroke="none"/>
        {person.hair==='bald'?<path d="M-42 -5Q-48 -32 -23 -43L-17 -32Q-31 -16 -30 1M28 -36Q50 -31 43 0L33 -2Z" fill={person.hairColor}/>:<path d={person.hair==='spike'?'M-47 1L-49 -30L-62 -34L-43 -49L-45 -63L-16 -57L6 -70L14 -58L42 -56L55 -37L41 -7L31 -28L-19 -19L-9 -33L-31 -21Z':'M-48 15L-54 -19Q-51 -60 0 -60Q47 -61 52 -26L45 9L31 -17Q8 -16 -14 -35Q-27 -10 -41 -6Z'} fill={person.hairColor}/>}
        <g strokeLinecap="round">
          <path d={'M-29 '+(-13-poseBrow(expression))+'L-10 -14M10 -14L29 '+(-13-poseBrow(expression))} strokeWidth="3"/>
          {[-1,1].map(side=><g key={side}><ellipse cx={side*19} cy={-2+pose.eyeDy} rx="9" ry={pose.blink?1:poseEye(expression)} fill="#f8e8de" strokeWidth="2"/>{!pose.blink&&<circle cx={side*19+3+pose.eyeDx} cy={-2+pose.eyeDy} r="3.2" fill={ink} stroke="none"/>}</g>)}
          <path d="M1 0L-5 13L2 15" stroke="#9a5960" fill="none" strokeWidth="2"/>
          {mouth>3?<ellipse cx="2" cy="27" rx={expression==='surprised'?8:9} ry={mouth*.55} fill="#51263c" strokeWidth="2"/>:<path d={expression==='happy'?'M-9 25Q2 38 13 23':expression==='sad'?'M-9 29Q2 22 12 28':'M-8 27Q3 29 12 25'} fill="none" stroke="#633044" strokeWidth="2.3"/>}
          <path d="M-31 13h8m49 0h6" stroke="#f4ae93" opacity=".65" strokeWidth="2"/>
        </g>
      </g>
    </g>
  </g>;
}

// --- Nhân vật từ asset thật (Phase C) -------------------------------------------
// Ảnh phẳng chỉ animate bằng transform cả hình: di chuyển, nghiêng, nhấp nhô
// thở, đu đưa khi đi. Không giả vờ có xương khớp — muốn cử động từng bộ
// phận thì dùng artwork nhiều lớp (mỗi lớp transform riêng) hoặc sprite sheet.
// Độ cao lông mày / độ mở mắt theo biểu cảm (tách khỏi ActorArt để dùng chung).
const poseBrow=(expression:Actor['expression'])=>expression==='angry'?6:expression==='afraid'||expression==='sad'?-4:expression==='doubt'?5:0;
const poseEye=(expression:Actor['expression'])=>expression==='alarm'||expression==='surprised'?7:expression==='angry'?3:5;

const layerBox:Record<LayerPart,{x:number;y:number;w:number;h:number}> = {
  head:{x:-70,y:-420,w:140,h:150}, torso:{x:-75,y:-290,w:150,h:170},
  'arm-left':{x:-118,y:-290,w:56,h:175}, 'arm-right':{x:62,y:-290,w:56,h:175},
  'leg-left':{x:-72,y:-140,w:62,h:140}, 'leg-right':{x:10,y:-140,w:62,h:140},
};

export function CutoutActor({actor,frame,talk,visual,clipId}:{actor:Actor;frame:number;talk:boolean;visual:CharacterVisual;clipId:string}) {
  if(visual.mode==='svg')return null;
  const raw=frame/30;
  const m=actorPoseAt(actor,frame,talk);
  const pulse=talk?1+.015*Math.sin(raw*9):1;
  const outer='translate('+(actor.x+m.dx)+' '+(645+m.bob)+') rotate('+m.lean+') scale('+(m.dir*pulse)+' '+(pulse*m.breathe)+')';
  if(visual.mode==='png'){
    const h=400, w=h*visual.width/visual.height;
    return <g transform={outer}><image href={visual.image} x={-w/2} y={-h} width={w} height={h} preserveAspectRatio="xMidYMid meet"/></g>;
  }
  if(visual.mode==='layered'){
    const swing=actor.action==='walk'||actor.action==='run'?Math.sin(m.phase)*14*m.force:Math.sin(raw*1.2)*2;
    return <g transform={outer}>
      <ellipse cx="0" cy="3" rx="66" ry="13" fill="#090e1a" opacity=".66"/>
      {visual.layers.map(layer=>{
        const box=layerBox[layer.part];
        const img=<image href={layer.image} x={box.x} y={box.y} width={box.w} height={box.h} preserveAspectRatio="xMidYMid meet"/>;
        if(layer.part==='head')return <g key={layer.part} transform={'translate(0 '+m.bob*.5+') rotate('+(Math.sin(raw*1.2)*2)+')'}>{img}</g>;
        if(layer.part==='arm-left')return <g key={layer.part} transform={'translate(-90 -285) rotate('+(-swing)+') translate(90 285)'}>{img}</g>;
        if(layer.part==='arm-right')return <g key={layer.part} transform={'translate(90 -285) rotate('+swing+') translate(-90 285)'}>{img}</g>;
        return <g key={layer.part}>{img}</g>;
      })}
    </g>;
  }
  if(visual.mode==='sprite'){
    const index=spriteFrame(visual.cols,visual.rows,frame,visual.frameFps);
    const col=index%visual.cols, row=Math.floor(index/visual.cols);
    const fw=visual.width/visual.cols, fh=visual.height/visual.rows;
    const scale=400/fh, dw=fw*scale;
    return <g transform={outer}>
      <clipPath id={clipId}><rect x={-dw/2} y={-400} width={dw} height={400}/></clipPath>
      <image href={visual.image} x={-dw/2-col*dw} y={-400-row*400} width={visual.width*scale} height={visual.height*scale} clipPath={'url(#'+clipId+')'} preserveAspectRatio="none"/>
    </g>;
  }
  // video: footage nhân vật chạy trong khung foreignObject (Chrome/Edge).
  // Chưa kiểm chứng trên máy test (không có Chrome/Edge) — xem KNOWN_ISSUES.
  return <g transform={outer}><foreignObject x="-110" y="-420" width="220" height="420">
    <Video src={visual.url} muted style={{width:'100%',height:'100%',objectFit:'cover'}}/>
  </foreignObject></g>;
}


// --- Ánh sáng điện ảnh (Phase D) ------------------------------------------------
// Lớp ánh sáng vẽ trên nhân vật/đạo cụ, dưới phụ đề. Mọi thông số từ
// resolveLighting (dữ liệu cảnh + ghi đè manifest): điện thoại trong phòng
// tối sáng nhân vật gần đó, beat reveal tăng rim, flicker xác định theo frame.
export function LightingOverlay({lighting,t}:{lighting:ResolvedLighting;t:number}) {
  const flick=flickerLevel(t,lighting.flickerSeed);
  const key=lighting.keyOpacity*flick;
  return <>
    <defs>
      <radialGradient id="keyGlow"><stop stopColor={lighting.keyColor} stopOpacity=".8"/><stop offset="1" stopColor={lighting.keyColor} stopOpacity="0"/></radialGradient>
      <radialGradient id="phoneGlowGrad"><stop stopColor="#8fe3d4" stopOpacity=".9"/><stop offset="1" stopColor="#8fe3d4" stopOpacity="0"/></radialGradient>
      <linearGradient id="raysGrad" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff8de" stopOpacity=".28"/><stop offset="1" stopColor="#fff8de" stopOpacity="0"/></linearGradient>
      <radialGradient id="lightVignette"><stop offset=".55" stopColor="#080a16" stopOpacity="0"/><stop offset="1" stopColor="#080a16" stopOpacity="1"/></radialGradient>
    </defs>
    <rect width="540" height="960" fill={lighting.keyColor} opacity={lighting.fillOpacity*.28*flick}/>
    <ellipse cx="270" cy="300" rx="330" ry="240" fill="url(#keyGlow)" opacity={key}/>
    <rect x="0" y="0" width="26" height="960" fill={lighting.rimColor} opacity={lighting.rimOpacity*.5}/>
    <rect x="514" y="0" width="26" height="960" fill={lighting.rimColor} opacity={lighting.rimOpacity*.5}/>
    {lighting.windowRays&&<g opacity={.8*flick}>
      <path d="M180 0L60 960H150L240 0Z" fill="url(#raysGrad)"/>
      <path d="M300 0L240 960H320L380 0Z" fill="url(#raysGrad)" opacity=".7"/>
    </g>}
    {lighting.neonColor&&<rect width="540" height="960" fill={lighting.neonColor} opacity={.07}/>}
    {lighting.phoneGlow&&<ellipse cx={lighting.phoneGlow.x} cy={lighting.phoneGlow.y} rx={lighting.phoneGlow.radius} ry={lighting.phoneGlow.radius*.8} fill="url(#phoneGlowGrad)" opacity={lighting.phoneGlow.intensity}/>}
    <rect width="540" height="960" fill="#000" opacity={lighting.shadowOpacity*.28}/>
    <rect width="540" height="960" fill="url(#lightVignette)" opacity={lighting.vignette}/>
  </>;
}

export function Atmosphere({shot,p,t}:{shot:Shot;p:Palette;t:number}) {
  return <>
    {shot.weather==='rain'&&<g stroke="#9fd2e2" strokeWidth="1.5" opacity=".34">{Array.from({length:34},(_,i)=>{
      const x=(i*83)%665-60, y=(i*191+t*(345+i%6*31))%1020-20;
      return <path key={i} d={'M'+x+' '+y+'l-12 29'}/>;
    })}</g>}
    {shot.weather==='fog'&&<g opacity=".17">{[0,1,2].map(i=><ellipse key={i} cx={200+Math.sin(t*.4+i)*130} cy={570+i*50} rx="310" ry="64" fill="url(#pool)"/>)}</g>}
    {(shot.light==='window'||shot.light==='day'||shot.light==='phone')&&<g fill="#fff8de">{Array.from({length:10},(_,i)=>{
      const hx=hashSeed('dust-x'+i)%540, hy=hashSeed('dust-y'+i)%700;
      const x=(hx+t*(3+i%4))%540, y=120+((hy+t*(5+i%3))%560);
      return <circle key={i} cx={x} cy={y} r={1+i%2*.7} opacity={.18+.14*Math.sin(t*1.5+i)}/>;
    })}</g>}
    <path d="M0 678L63 643H0ZM540 680L496 651L540 635Z" fill={p.ink} opacity=".8"/>
    {Array.from({length:12},(_,i)=><circle key={i} cx={(i*71+t*(4+i%5))%565} cy={(i*133+t*(7+i%4))%900} r={1+i%3*.55} fill={p.rim} opacity={.12+.13*Math.sin(t+i)**2}/>)}
    <rect width="540" height="960" fill="url(#vignette)" pointerEvents="none"/>
  </>;
}
