
import React,{useEffect,useState} from 'react';
import {AbsoluteFill,Composition,registerRoot,useCurrentFrame,delayRender,continueRender,cancelRender} from 'remotion';
import {ActorArt,Atmosphere,clamp,PropArt,SetArt} from './art.tsx';
import {camera} from './camera.ts';
import {palettes} from './assets.ts';
import {tomorrow} from './examples.ts';
import {fps} from './schema.ts';
import type {Film,Shot} from './schema.ts';

const FilmComposition=({film}:{film:Film})=>{
  const [backgroundHandle]=useState(()=>film.background?delayRender('Đợi ảnh nền của phim'):undefined);
  useEffect(()=>{
    if(backgroundHandle===undefined||!film.background)return;
    const image=new Image();
    image.src=film.background;
    void image.decode().then(()=>continueRender(backgroundHandle),()=>cancelRender(Error('Ảnh nền không mở được.')));
  },[backgroundHandle,film.background]);
  const frame=useCurrentFrame();
  const shot=film.shots.find(s=>frame<s.start+s.frames)??film.shots.at(-1)!;
  const local=frame-shot.start,t=local/fps,p=palettes[film.story.style];
  const c=camera(shot,local);
  const cue=shot.cues.find(s=>frame>=s.start&&frame<s.end);
  const preset=film.story.subtitleStyle;
  const opens=shot.actors.some(a=>a.action==='open-door')?clamp((t-.75)/2):0;
  const transition=shot.transition==='flash'?Math.max(0,.64-local*.15):shot.transition==='fade'?Math.max(0,.85-local*.06):0;
  const lines=cue?.text.split('\n')??[];
  const scale=c.zoom;
  return <AbsoluteFill style={{background:p.ink,fontFamily:'Arial, sans-serif'}}>
    <svg viewBox="0 0 540 960" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <g transform={'translate('+(270+c.x)+' '+(462+c.y)+') rotate('+c.angle+') scale('+scale+') translate(-270 -462)'}>
        <g style={{filter:shot.move==='focus'&&local<19?'blur('+((19-local)/14)+'px)':undefined}}><SetArt shot={shot} p={p} t={t} offset={c.x}/>{film.background&&<image href={film.background} x="-172" y="-244" width="884" height="1448" preserveAspectRatio="xMidYMid slice"/>}</g>
        {shot.props.filter(a=>['door','clock','tv','computer','mirror','desk'].includes(a.id)).map((prop,i)=><PropArt key={i} prop={prop} t={t} opens={opens}/>)}
        {shot.actors.map((actor,i)=><ActorArt key={actor.id+'-'+i} actor={actor} frame={local} talk={actor.action==='talk'||cue?.speaker===actor.id} level={cue?.levels?.[frame-cue.start]??(.25+.15*Math.sin(local*.55))} offset={c.x*.13}/>)}
        {shot.props.filter(a=>!['door','clock','tv','computer','mirror','desk'].includes(a.id)).map((prop,i)=><PropArt key={i} prop={prop} t={t} opens={opens}/>)}
      </g>
      <Atmosphere shot={shot} p={p} t={t}/>
      <rect width="540" height="960" fill={shot.transition==='flash'?p.rim:'#0b1022'} opacity={transition}/>
      {lines.length>0&&<g>
        <rect x={preset==='minimal'?54:40} y={744-(lines.length-1)*14} width={preset==='minimal'?432:460} height={lines.length===1?43:68} rx={preset==='bold'?6:10} fill="#101222" opacity={preset==='minimal'?.32:.78}/>
        {preset==='cinematic'&&<path d="M53 746h34" stroke={p.rim} strokeWidth="3" opacity=".8"/>}
        {lines.map((line,i)=><text key={i} x="270" y={771+i*26-(lines.length-1)*14}
          textAnchor="middle" fontFamily="Arial,sans-serif" fontSize={preset==='bold'?25:preset==='minimal'?20:22}
          stroke="#0b1021" strokeWidth="2.5" paintOrder="stroke" fontWeight={preset==='minimal'?500:700} fill="#fffdf5">
          {preset==='karaoke'&&cue?line.split(' ').map((word,j)=>{
            const previous=lines.slice(0,i).reduce((n,item)=>n+item.split(' ').length,0);
            const active=Math.floor((frame-cue.start)/(cue.end-cue.start)*lines.join(' ').split(' ').length);
            return <tspan key={j} fill={active===previous+j?p.rim:undefined}>{j?' ':''}{word}</tspan>;
          }):line}
        </text>)}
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
