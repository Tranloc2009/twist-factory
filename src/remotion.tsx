
import React,{useEffect,useState} from 'react';
import {AbsoluteFill,Composition,registerRoot,useCurrentFrame,useVideoConfig,delayRender,continueRender} from 'remotion';
import {ActorArt,Atmosphere,clamp,CutoutActor,LightingOverlay,PropArt,SetArt} from './art.tsx';
import {camera,screenX} from './camera.ts';
import {actorStageX,DEFAULT_PARALLAX,parallaxCompensation,resolveLighting} from './cinematics.ts';
import {palettes,castLibrary} from './assets.ts';
import {subtitlePreset,wordTimings} from './subtitles.ts';
import {tomorrow} from './examples.ts';
import {fps} from './schema.ts';
import {visualImageUrls} from './visuals.ts';
import type {Film,Shot} from './schema.ts';

const FilmComposition=({film}:{film:Film})=>{
  // Preload ảnh nền chung + mọi ảnh per-scene trong visual trước khi dựng.
  const visualUrls=[...(film.background?[film.background]:[]),...visualImageUrls(film.visuals)];
  const [imagesHandle]=useState(()=>visualUrls.length?delayRender('Đợi ảnh của phim'):undefined);
  useEffect(()=>{
    if(imagesHandle===undefined)return;
    let done=false;
    Promise.all(visualUrls.map(src=>new Promise<void>(resolve=>{const image=new Image();image.src=src;void image.decode().then(()=>resolve(),()=>resolve());})))
      .then(()=>{if(!done)continueRender(imagesHandle);});
    return ()=>{done=true;};
  },[imagesHandle]);
  const rawFrame=useCurrentFrame();
  // 60fps (Phase G): timeline kịch bản tính theo 30fps — quy frame hiện tại
  // về thang 30fps để mọi chuyển động, camera, phụ đề chạy đúng tốc độ.
  // Ở 30fps thì frame giữ nguyên.
  const {fps: videoFps} = useVideoConfig();
  const frame = videoFps === 60 ? Math.round(rawFrame * 30 / 60) : rawFrame;
  const shot=film.shots.find(s=>frame<s.start+s.frames)??film.shots.at(-1)!;
  const local=frame-shot.start,t=local/fps,p=palettes[film.story.style];
  // Camera tracking (Phase D): bám theo vị trí thật của nhân vật chính
  // (kể cả khi đang đi/chạy), thay vì neo vào vị trí tĩnh trong kịch bản.
  const subjectX=shot.actors[0]?actorStageX(shot.actors[0],local):undefined;
  const c=camera(shot,local,subjectX);
  const cue=shot.cues.find(s=>frame>=s.start&&frame<s.end);
  const preset=film.story.subtitleStyle;
  const sub=subtitlePreset(preset);
  const subPosition=film.subtitlePosition??'bottom';
  // Font phụ đề từ Thư viện (Phase F): @font-face tải từ URL studio (cần
  // Studio đang chạy khi dựng); tải lỗi thì trình duyệt dùng Arial dự phòng.
  const subFontFamily=film.subtitleFontFamily?`'${film.subtitleFontFamily}', Arial, sans-serif`:'Arial, sans-serif';
  const opens=shot.actors.some(a=>a.action==='open-door')?clamp((t-.75)/2):0;
  const transition=shot.transition==='flash'?Math.max(0,.64-local*.15):shot.transition==='fade'?Math.max(0,.85-local*.06):0;
  const lines=cue?.text.split('\n')??[];
  // Vị trí hộp phụ đề (Phase F): dưới cùng mặc định, trên cùng khi chọn.
  const subBoxY=subPosition==='top'?100:744-(lines.length-1)*14;
  const subTextY=(i:number)=>subPosition==='top'?127+i*26:771+i*26-(lines.length-1)*14;
  // Tô từ theo tỉ lệ thời gian (ước lượng, không phải timestamp âm vị):
  // từ đang đọc tô màu rim, kinetic thì từ chưa tới mờ đi.
  const wordTimingsForLine=(line:string,lineIndex:number)=>{
    if(!cue||!sub.wordHighlight)return null;
    const all=wordTimings({...cue,text:cue.text});
    const before=lines.slice(0,lineIndex).join(' ').split(' ').filter(Boolean).length;
    const words=line.split(' ').filter(Boolean);
    return words.map((word,j)=>({...all[before+j],word}));
  };
  const scale=c.zoom;
  // Nền per-scene (Phase C) thay nền chung của cả tập khi cảnh có gán asset.
  const visual=film.visuals?.[shot.id];
  const sceneBackground=visual?.background??film.background;
  // Parallax 2.5D (Phase D): mỗi lớp dịch bằng hệ số của nó nhân độ dịch
  // camera. Mọi lớp đã nằm trong nhóm camera (dịch 100%) nên phần bù cần
  // cộng thêm là (hệ số − 1) × độ dịch — sửa luôn cách tính cũ ở Phase C
  // (trung cảnh/tiền cảnh cũ dịch tới 1.4×/2.1×, ngược với độ sâu thật).
  const px=visual?.parallax??DEFAULT_PARALLAX;
  const comp=(factor:number)=>parallaxCompensation(factor,c.x,c.y);
  const lighting=visual?.lighting??resolveLighting(shot);
  // Ánh sáng vẽ ở không gian màn hình nên vị trí phone glow phải đổi từ
  // tọa độ sân khấu sang tọa độ màn hình theo camera hiện tại.
  const screenLighting=lighting.phoneGlow?{...lighting,phoneGlow:{...lighting.phoneGlow,
    x:screenX(lighting.phoneGlow.x,c),y:462+c.y+(lighting.phoneGlow.y-462)*c.zoom}}:lighting;
  return <AbsoluteFill style={{background:p.ink,fontFamily:'Arial, sans-serif'}}>
    {film.subtitleFontUrl&&<style>{`@font-face{font-family:'${film.subtitleFontFamily}';src:url(${film.subtitleFontUrl});font-display:swap;}`}</style>}
    <svg viewBox="0 0 540 960" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <g transform={'translate('+(270+c.x)+' '+(462+c.y)+') rotate('+c.angle+') scale('+scale+') translate(-270 -462)'}>
        <g style={{filter:shot.move==='focus'&&local<19?'blur('+((19-local)/14)+'px)':undefined}}><SetArt shot={shot} p={p} t={t} offset={c.x}/>{sceneBackground&&<g transform={'translate('+comp(px.background).x+' '+comp(px.background).y+')'}><image href={sceneBackground} x="-172" y="-244" width="884" height="1448" preserveAspectRatio="xMidYMid slice"/></g>}</g>
        {visual?.midground&&<g transform={'translate('+comp(px.midground).x+' '+comp(px.midground).y+')'}><image href={visual.midground} x="-172" y="-244" width="884" height="1448" preserveAspectRatio="xMidYMid slice"/></g>}
        {shot.props.filter(a=>['door','clock','tv','computer','mirror','desk'].includes(a.id)).map((prop,i)=><PropArt key={i} prop={prop} t={t} opens={opens}/>)}
        {shot.actors.map((actor,i)=>{
          const override=visual?.actors?.[actor.id];
          const inner=override&&override.mode!=='svg'
            ?<CutoutActor key={actor.id+'-'+i} actor={actor} frame={local} talk={actor.action==='talk'||cue?.speaker===actor.id} visual={override} clipId={shot.id+'-'+actor.id}/>
            :<ActorArt key={actor.id+'-'+i} actor={actor} frame={local} talk={actor.action==='talk'||cue?.speaker===actor.id} level={cue?.levels?.[frame-cue.start]??(.25+.15*Math.sin(local*.55))} offset={0}/>;
          return <g key={'px-'+actor.id+'-'+i} transform={'translate('+comp(px.character).x+' '+comp(px.character).y+')'}>{inner}</g>;
        })}
        {shot.props.filter(a=>!['door','clock','tv','computer','mirror','desk'].includes(a.id)).map((prop,i)=><PropArt key={i} prop={prop} t={t} opens={opens}/>)}
        {visual?.foreground&&<g transform={'translate('+comp(px.foreground).x+' '+comp(px.foreground).y+')'} opacity=".92"><image href={visual.foreground} x="-172" y="-244" width="884" height="1448" preserveAspectRatio="xMidYMid slice"/></g>}
      </g>
      <Atmosphere shot={shot} p={p} t={t}/>
      <LightingOverlay lighting={screenLighting} t={t}/>
      {(visual?.overlays??[]).map((overlay,i)=><image key={i} href={overlay} x="0" y="0" width="540" height="960" preserveAspectRatio="xMidYMid slice" opacity=".9"/>)}
      <rect width="540" height="960" fill={shot.transition==='flash'?p.rim:'#0b1022'} opacity={transition}/>
      {lines.length>0&&<g>
        {sub.speakerChip&&cue?.speaker&&<g>
          <rect x={270-((castLibrary[cue.speaker]?.name??cue.speaker).length*7+16)/2} y={subBoxY-30} width={(castLibrary[cue.speaker]?.name??cue.speaker).length*7+16} height={22} rx={11} fill={p.rim} opacity=".92"/>
          <text x="270" y={subBoxY-14} textAnchor="middle" fontFamily={subFontFamily} fontSize={13} fontWeight={700} fill="#101222">{castLibrary[cue.speaker]?.name??cue.speaker}</text>
        </g>}
        <rect x={preset==='minimal'?54:40} y={subBoxY} width={preset==='minimal'?432:460} height={lines.length===1?43:68} rx={preset==='bold'?6:10} fill="#101222" opacity={sub.backgroundOpacity}/>
        {preset==='cinematic'&&<path d={'M53 '+(subBoxY+2)+'h34'} stroke={p.rim} strokeWidth="3" opacity=".8"/>}
        {lines.map((line,i)=>{
          const timings=wordTimingsForLine(line,i);
          return <text key={i} x="270" y={subTextY(i)}
            textAnchor="middle" fontFamily={subFontFamily} fontSize={sub.fontSize}
            stroke="#0b1021" strokeWidth="2.5" paintOrder="stroke" fontWeight={sub.fontWeight} fill="#fffdf5">
            {timings?timings.map((timing,j)=>{
              const active=frame>=timing.start&&frame<timing.end;
              const upcoming=sub.kinetic&&frame<timing.start;
              return <tspan key={j} fill={active?p.rim:undefined} opacity={upcoming?.25:1}>{j?' ':''}{timing.word}</tspan>;
            }):line}
          </text>;
        })}
      </g>}
    </svg>
  </AbsoluteFill>;
};
let start=0;
const exampleFilm:Film={story:tomorrow,shots:tomorrow.scenes.map(s=>{
  const frames=Math.round(s.seconds*fps), result={...s,start,frames,cues:[]};
  start+=frames;
  return result;
}),frames:Math.round(tomorrow.scenes.reduce((n,s)=>n+s.seconds*fps,0))};

const Root=()=> <Composition id="TwistFilm" width={1080} height={1920} fps={fps} durationInFrames={exampleFilm.frames}
  component={FilmComposition} defaultProps={{film:exampleFilm}}
  calculateMetadata={({props})=>({durationInFrames:props.film.frames})}/>;
registerRoot(Root);
