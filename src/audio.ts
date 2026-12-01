
import {join} from 'node:path';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fps} from './schema.ts';
import type {Actor,Cue,Film,Scene,Shot,Story} from './schema.ts';
import {decodeWav,encodeWav,getProvider,sampleRate,speech} from './voice.ts';

const samplesPerFrame=sampleRate/fps;
const maxLine=32;
export function captionGroups(text:string):string[] {
  const lines:string[]=[];
  let current='';
  for(const item of text.trim().split(/\s+/u).filter(Boolean)){
    const parts=item.match(/.{1,32}/gu)??[];
    for(const word of parts){
      if(current && current.length+word.length+1>maxLine){lines.push(current);current='';}
      current+=(current?' ':'')+word;
    }
  }
  if(current)lines.push(current);
  return Array.from({length:Math.ceil(lines.length/2)},(_,i)=>lines.slice(i*2,i*2+2).join('\n'));
}
function sentences(text:string){
  return text.split('\n').flatMap(paragraph=>paragraph.match(/[^.!?…]+(?:[.!?…]+[”"]?|$)/gu)??[]).flatMap(s=>{
    if(s.trim().length<125)return [s.trim()];
    const groups=captionGroups(s);
    return groups.map(g=>g.replace(/\n/g,' '));
  }).filter(Boolean);
}

function trimNeuralSilence(samples:Float32Array) {
  let first=0,last=samples.length-1;
  while(first<last&&Math.abs(samples[first])<.009)first++;
  while(last>first&&Math.abs(samples[last])<.009)last--;
  return samples.subarray(Math.max(0,first-Math.round(sampleRate*.055)),
    Math.min(samples.length,last+Math.round(sampleRate*.10)+1));
}
function addCues(text:string, start:number,end:number,speaker?:Actor['id'],levels?:number[]){
  const groups=captionGroups(text);
  const total=groups.reduce((n,g)=>n+g.length,0);
  let weight=0;
  return groups.flatMap(g=>{
    const a=start+Math.floor((end-start)*weight/total);
    weight+=g.length;
    const b=start+Math.floor((end-start)*weight/total);
    return b>a?[{start:a,end:b,text:g,speaker,levels:levels?.slice(a-start,b-start)}]:[];
  });
}

export async function prepareAudio(story:Story,dir:string,cache:string,audioImports:Record<string,string>,check:()=>void) {
  await mkdir(dir,{recursive:true});
  const shots:Shot[]=[];
  const provider=getProvider(story.language);
  const neural=provider.id.startsWith('piper:')||provider.id.startsWith('edge:');
  const segments:{at:number;samples:Float32Array;gain?:number}[]=[];
  let synthesized=0;
  let start=0;
  for(const scene of story.scenes){
    check();
    const cues:Cue[]=[];
    const lines:{speaker?:Actor['id'];text:string}[]=[
      ...sentences(scene.narration).map(text=>({text})),
      ...scene.dialogue.flatMap(({speaker,text})=>sentences(text).map(text=>({speaker,text})))
    ];
    let cursor=start+(scene.beat==='hook'?4:9);
    const importPath=audioImports[scene.id];
    if(importPath){
      const data=decodeWav(await readFile(importPath));
      if(!data.some(value=>Math.abs(value)>.015))throw Error('Cảnh '+scene.id+' có âm thanh nhập gần như im lặng.');
      const end=cursor+Math.ceil(data.length/samplesPerFrame);
      segments.push({at:cursor,samples:data});
      cues.push(...addCues(scene.subtitle??lines.map(x=>x.text).join(' '),cursor,end));
      cursor=end;
    }else{
      for(const [index,line] of lines.entries()){
        check();
        const raw=await speech(cache,line.text,story,line.speaker,scene.beat,provider);
        const data=neural?trimNeuralSilence(raw):raw;
        synthesized++;
        const end=cursor+Math.ceil(data.length/samplesPerFrame);
        const levels=Array.from({length:end-cursor},(_,i)=>{
          let max=0;
          for(let j=Math.floor(i*samplesPerFrame);j<Math.min(data.length,(i+1)*samplesPerFrame);j+=8)max=Math.max(max,Math.abs(data[j]));
          return Math.min(1,max*4);
        });
        segments.push({at:cursor,samples:data,gain:neural&&scene.beat==='ending'?.91:1});
        if(scene.subtitle===undefined)cues.push(...addCues(line.text,cursor,end,line.speaker,levels));
        const next=lines[index+1];
        const dramaticPause=scene.beat==='reveal'||scene.beat==='ending'||/^[“"]/.test(next?.text??'');
        cursor=end+(next&&neural?(dramaticPause?10:5):3);
      }
      if(scene.subtitle!==undefined && (lines.length||scene.subtitle.trim()))cues.push(...addCues(scene.subtitle,start+4,lines.length?Math.max(start+5,cursor-3):start+Math.floor(scene.seconds*fps)));
    }
    const frames=Math.max(Math.round(scene.seconds*fps),cursor-start+10);
    shots.push({...scene,start,frames,cues});
    start+=frames;
  }
  if(start/fps>150)throw Error('Âm thanh làm phim dài trên 150 giây. Hãy rút ngắn lời thoại.');
  const film:Film={story,shots,frames:start,voiceProvider:synthesized?provider.id:undefined};
  const mix=mixAudio(film,segments);
  await writeFile(join(dir,'mix.wav'),encodeWav(mix.samples));
  return {film,peakDb:mix.peakDb,spokenClips:segments.length};
}

const bySound:Record<Scene['sounds'][number],{freq:number;seconds:number;gain:number;noise:number}> = {
  step:{freq:88,seconds:.18,gain:.1,noise:.3},door:{freq:68,seconds:.7,gain:.12,noise:.45},
  knock:{freq:156,seconds:.22,gain:.13,noise:.25},ping:{freq:830,seconds:.54,gain:.095,noise:0},
  rain:{freq:67,seconds:4,gain:.032,noise:.9},wind:{freq:52,seconds:2,gain:.065,noise:.7},
  heart:{freq:56,seconds:.43,gain:.13,noise:0},rise:{freq:91,seconds:1.3,gain:.105,noise:.15},
  impact:{freq:57,seconds:.73,gain:.13,noise:.34},room:{freq:51,seconds:3,gain:.026,noise:.23},
  elevator:{freq:525,seconds:.63,gain:.1,noise:.03},cut:{freq:225,seconds:.26,gain:.08,noise:.5}
};
const tau=Math.PI*2;
function mixAudio(film:Film,segments:{at:number;samples:Float32Array;gain?:number}[]){
  const length=Math.ceil(film.frames*samplesPerFrame);
  const voice=new Float32Array(length),duck=new Float32Array(length),mix=new Float32Array(length);
  for(const clip of segments){
    const from=Math.round(clip.at*samplesPerFrame), to=Math.min(length,from+clip.samples.length);
    const max=clip.samples.reduce((m,v)=>Math.max(m,Math.abs(v)),0);
    const scale=.65*(clip.gain??1)/Math.max(.20,max);
    for(let i=from;i<to;i++) voice[i]+=clip.samples[i-from]*scale;
    const fade=Math.round(.16*sampleRate);
    for(let i=Math.max(0,from-fade);i<Math.min(length,to+fade);i++){
      const envelope=i<from?(i-from+fade)/fade:i>to?(to+fade-i)/fade:1;
      duck[i]=Math.max(duck[i],envelope);
    }
  }
  let rnd=365;
  const noise=()=>{rnd=(1664525*rnd+1013904223)>>>0;return rnd/2147483648-1;};
  for(const scene of film.shots){
    const from=Math.round(scene.start*samplesPerFrame), to=Math.round((scene.start+scene.frames)*samplesPerFrame);
    const harmonic=scene.music==='soft'?[110,164.81,220]:[55,82.41,116.54];
    if(scene.music!=='none')for(let i=from;i<Math.min(to,length);i++){
      const t=i/sampleRate, envelope=Math.min(1,(i-from)/3600,(to-i)/7200);
      const beat=.54+.46*Math.sin(t*.92+Math.sin(t*.26))**2;
      const tone=Math.sin(tau*harmonic[0]*t)*.47+Math.sin(tau*harmonic[1]*t)*.28+Math.sin(tau*harmonic[2]*t)*.22;
      mix[i]+=tone*beat*envelope*(1-duck[i]*.74)*.104;
    }
    for(const [k,sound] of scene.sounds.entries()){
      const seq=sound==='step'?[0,.46,.92,1.38]:sound==='knock'?[0,.27,.61]:sound==='heart'?[0,.53,1.15]:[0];
      const fx=bySound[sound];
      const entry=sound==='rise'?.65:sound==='ping'?.13:.27+k*.38;
      for(const lag of seq){
        const begin=from+Math.round((entry+lag)*sampleRate);
        let smoothed=0;
        for(let j=0;j<fx.seconds*sampleRate && begin+j<Math.min(to,length);j++){
          const t=j/sampleRate,r=t/fx.seconds;
          smoothed=smoothed*.68+noise()*.32;
          const envelope=Math.min(1,r*28)*(sound==='rise'?Math.sin(Math.PI*r):Math.pow(1-r,2));
          const phase=tau*fx.freq*t*(sound==='rise'?1+r:sound==='impact'?1-r*.4:1);
          mix[begin+j]+=(Math.sin(phase)*(1-fx.noise)+smoothed*fx.noise)*envelope*fx.gain*(1-duck[begin+j]*.37);
        }
      }
    }
  }
  let peak=0;
  for(let i=0;i<length;i++){
    mix[i]+=voice[i];
    peak=Math.max(peak,Math.abs(mix[i]));
  }
  const gain=peak>.87?.87/peak:1;
  if(gain!==1)for(let i=0;i<length;i++)mix[i]*=gain;
  return {samples:mix,peakDb:20*Math.log10(Math.max(.00001,peak*gain))};
}

export function subtitles(film:Film){
  const timestamp=(frame:number)=>{
    const ms=Math.round(frame*1000/fps);
    return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(n=>String(n).padStart(2,'0')).join(':')+','+String(ms%1000).padStart(3,'0');
  };
  return film.shots.flatMap(s=>s.cues).map((c,i)=>[i+1,timestamp(c.start)+' --> '+timestamp(c.end),c.text,''].join('\r\n')).join('\r\n');
}
