import {join} from 'node:path';
import {mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fps} from './schema.ts';
import type {Actor,Cue,Film,Scene,Shot,Story} from './schema.ts';
import {decodeWav,encodeWav,getProvider,sampleRate,speech} from './voice.ts';
import type {PacingParams} from './pacing.ts';
import {applyFades,crossfade,defaultAudioConfig,duckingGain,loopAudio,measureAudio,normalizeToPeak,trackOfSound} from './mixer.ts';
import type {AudioConfig,AudioTrackName,MixReport} from './mixer.ts';
import {applySubtitleEdits,checkSubtitleCues,toSrt,toVtt} from './subtitles.ts';
import type {SubtitleEdit} from './subtitles.ts';
import {root} from './io.ts';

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

/** File âm thanh import: WAV đọc trực tiếp, MP3/M4A/OGG chuyển qua FFmpeg
 *  (ghi file tạm vì FFmpeg không vá được header WAV khi ghi ra pipe). */
function importedFfmpegPath():string{
  if(process.env.TWIST_FFMPEG)return process.env.TWIST_FFMPEG;
  const platform=process.platform==='win32'?'win32-x64-msvc':process.platform+'-'+process.arch+'-gnu';
  const bundled=join(root,'node_modules','@remotion','compositor-'+platform,'ffmpeg'+(process.platform==='win32'?'.exe':''));
  return existsSync(bundled)?bundled:'ffmpeg';
}
export async function decodeImportedAudio(buffer:Buffer,fileType:string):Promise<Float32Array>{
  if(fileType==='wav')return decodeWav(buffer);
  if(!['mp3','m4a','ogg'].includes(fileType))throw Error('Chỉ trộn được WAV/MP3/M4A/OGG. File .'+fileType+' chưa hỗ trợ trong bản trộn.');
  const dir=await mkdtemp(join(tmpdir(),'twist-import-'));
  const input=join(dir,'in.'+fileType), out=join(dir,'out.wav');
  try{
    await writeFile(input,buffer);
    await new Promise<void>((resolve,reject)=>{
      const proc=spawn(importedFfmpegPath(),['-hide_banner','-loglevel','error','-y','-i',input,'-ac','1','-ar',String(sampleRate),'-f','wav',out],{windowsHide:true});
      let error='';
      proc.stderr.on('data',chunk=>{error=(error+String(chunk)).slice(-1000);});
      proc.once('error',()=>reject(Error('Cần FFmpeg để đọc file .'+fileType+'.')));
      proc.once('close',code=>{if(code!==0)reject(Error('Không đọc được file .'+fileType+': '+error.trim()));else resolve();});
    });
    return decodeWav(await readFile(out));
  }finally{
    await rm(dir,{recursive:true,force:true});
  }
}

export interface ImportedAudio {name:string; buffer:Buffer; fileType:string; license?:string; source?:string}
export interface PrepareAudioOptions {
  /** Cấu hình mixer (volume từng track, ducking). Mặc định = hành vi cũ. */
  audioConfig?: Partial<AudioConfig>;
  /** Giọng Edge riêng từng nhân vật (map mã rig → tên giọng vi-VN-…Neural). */
  characterVoices?: Map<string,string>;
  /** Nhạc nền import (thay nhạc tổng hợp, loop cả phim). */
  musicAsset?: ImportedAudio;
  /** SFX import theo mã asset trong Thư viện (đã giải mã sẵn theo cảnh). */
  sfxAssets?: Map<string,ImportedAudio>;
  /** Mã asset SFX import gán cho từng cảnh (manifest). */
  sceneSfx?: Record<string,string[]>;
  /** Sửa tay phụ đề theo cue (manifest). */
  subtitleEdits?: SubtitleEdit[];
}

type Segment={at:number;samples:Float32Array;gain?:number;track:AudioTrackName};

export async function prepareAudio(story:Story,dir:string,cache:string,audioImports:Record<string,string>,check:()=>void,pacing?:PacingParams,options:PrepareAudioOptions={}) {
  await mkdir(dir,{recursive:true});
  const config:AudioConfig={...defaultAudioConfig(),...(options.audioConfig??{}),
    ducking:{...defaultAudioConfig().ducking,...(options.audioConfig?.ducking??{})}};
  const warnings:string[]=[];
  const shots:Shot[]=[];
  const provider=getProvider(story.language);
  const neural=provider.id.startsWith('piper:')||provider.id.startsWith('edge:');
  const segments:Segment[]=[];
  const decodedSfx=new Map<string,Float32Array>();
  if(options.sfxAssets){
    for(const [id,asset] of options.sfxAssets){
      try{
        decodedSfx.set(id,await decodeImportedAudio(asset.buffer,asset.fileType));
      }catch(error){
        warnings.push(`SFX import “${asset.name}” không trộn được (${error instanceof Error?error.message:String(error)}) — đã bỏ qua, dùng hiệu ứng tổng hợp nếu có.`);
      }
    }
  }
  let musicSamples:Float32Array|undefined;
  if(options.musicAsset){
    try{
      musicSamples=await decodeImportedAudio(options.musicAsset.buffer,options.musicAsset.fileType);
    }catch(error){
      warnings.push(`Nhạc import “${options.musicAsset.name}” không trộn được (${error instanceof Error?error.message:String(error)}) — đã dùng nhạc tổng hợp.`);
    }
  }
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
      segments.push({at:cursor,samples:data,track:'dialogue'});
      cues.push(...addCues(scene.subtitle??lines.map(x=>x.text).join(' '),cursor,end));
      cursor=end;
    }else{
      for(const [index,line] of lines.entries()){
        check();
        // Giọng riêng từng nhân vật (Phase F): thoại dùng giọng Edge trong
        // Character Bible; lời kể dùng giọng theo kịch bản. Piper/eSpeak
        // không dùng tên giọng Edge, vẫn dùng hồ sơ giọng như trước.
        const edgeVoice=line.speaker?options.characterVoices?.get(line.speaker):undefined;
        const raw=await speech(cache,line.text,story,line.speaker,scene.beat,provider,edgeVoice);
        const data=neural?trimNeuralSilence(raw):raw;
        synthesized++;
        const end=cursor+Math.ceil(data.length/samplesPerFrame);
        const levels=Array.from({length:end-cursor},(_,i)=>{
          let max=0;
          for(let j=Math.floor(i*samplesPerFrame);j<Math.min(data.length,(i+1)*samplesPerFrame);j+=8)max=Math.max(max,Math.abs(data[j]));
          return Math.min(1,max*4);
        });
        segments.push({at:cursor,samples:data,gain:neural&&scene.beat==='ending'?.91:1,track:line.speaker?'dialogue':'narration'});
        if(scene.subtitle===undefined)cues.push(...addCues(line.text,cursor,end,line.speaker,levels));
        const next=lines[index+1];
        const dramaticPause=scene.beat==='reveal'||scene.beat==='ending'||/^[“"]/.test(next?.text??'');
        // Khoảng lặng theo profile pacing (Phase E): lặng dài trước reveal,
        // lặng ngắn giữa các câu thường. Không có pacing thì giữ hành vi cũ.
        const gapFrames=pacing?Math.round((dramaticPause?pacing.preRevealPauseSec:pacing.dialogueGapSec)*fps):(dramaticPause?10:5);
        cursor=end+(next&&neural?gapFrames:3);
      }
      if(scene.subtitle!==undefined && (lines.length||scene.subtitle.trim()))cues.push(...addCues(scene.subtitle,start+4,lines.length?Math.max(start+5,cursor-3):start+Math.floor(scene.seconds*fps)));
    }
    const frames=Math.max(Math.round(scene.seconds*fps),cursor-start+10);
    // Sửa tay phụ đề (Phase F): đổi text / dời thời gian cue, kẹp trong cảnh.
    let finalCues=cues;
    if(options.subtitleEdits?.length){
      const edited=applySubtitleEdits(cues,start,frames,options.subtitleEdits,scene.id);
      finalCues=edited.cues;
      warnings.push(...edited.warnings);
    }
    warnings.push(...checkSubtitleCues(finalCues,start,frames,scene.id));
    shots.push({...scene,start,frames,cues:finalCues});
    start+=frames;
  }
  if(start/fps>150)throw Error('Âm thanh làm phim dài trên 150 giây. Hãy rút ngắn lời thoại.');
  const film:Film={story,shots,frames:start,voiceProvider:synthesized?provider.id:undefined};
  // SFX import gán theo cảnh: đặt ở đầu cảnh + 0,3s, fade 0,02s tránh "tách".
  const importedSfxClips:{at:number;samples:Float32Array}[]=[];
  for(const shot of shots){
    for(const assetId of options.sceneSfx?.[shot.id]??[]){
      const samples=decodedSfx.get(assetId);
      if(!samples){warnings.push(`SFX import ở cảnh ${shot.id} (mã ${assetId}) không có âm thanh giải mã được — đã bỏ qua.`);continue;}
      importedSfxClips.push({at:shot.start+Math.round(0.3*fps),samples:applyFades(samples,0.02,0.05)});
    }
  }
  const {mix,report}=mixAudio(film,segments,config,musicSamples,importedSfxClips);
  report.warnings.push(...warnings);
  film.mixReport=report;
  await writeFile(join(dir,'mix.wav'),encodeWav(mix));
  return {film,peakDb:report.peakDb,spokenClips:segments.filter(s=>s.track==='narration'||s.track==='dialogue').length,report,warnings};
}

const bySound:Record<Scene['sounds'][number],{freq:number;seconds:number;gain:number;noise:number}> = {
  step:{freq:88,seconds:.18,gain:.1,noise:.3},door:{freq:68,seconds:.7,gain:.12,noise:.45},
  knock:{freq:156,seconds:.22,gain:.13,noise:.25},ping:{freq:830,seconds:.54,gain:.095,noise:0},
  rain:{freq:67,seconds:4,gain:.032,noise:.9},wind:{freq:52,seconds:2,gain:.065,noise:.7},
  heart:{freq:56,seconds:.43,gain:.13,noise:0},rise:{freq:91,seconds:1.3,gain:.105,noise:.15},
  impact:{freq:57,seconds:.73,gain:.13,noise:.34},room:{freq:51,seconds:3,gain:.026,noise:.23},
  elevator:{freq:525,seconds:.63,gain:.1,noise:.03},cut:{freq:225,seconds:.26,gain:.08,noise:.5},
  mechanical:{freq:120,seconds:.9,gain:.1,noise:.6}
};
const tau=Math.PI*2;
/**
 * Trộn 5 track riêng rồi cộng lại. Ducking: nhạc + ambience + SFX giảm khi
 * có giọng nói (mức theo cấu hình, mặc định bằng hành vi cũ: nhạc −74%,
 * ambience/SFX −37%). Chuẩn hoá đỉnh về 0.87 như trước.
 */
function mixAudio(film:Film,segments:Segment[],config:AudioConfig,importedMusic?:Float32Array,importedSfxClips:{at:number;samples:Float32Array}[]=[]){
  const length=Math.ceil(film.frames*samplesPerFrame);
  const tracks:Record<AudioTrackName,Float32Array>={
    narration:new Float32Array(length),dialogue:new Float32Array(length),
    music:new Float32Array(length),ambience:new Float32Array(length),sfx:new Float32Array(length)};
  const voiceActive=new Uint8Array(length);
  for(const clip of segments){
    const from=Math.round(clip.at*samplesPerFrame), to=Math.min(length,from+clip.samples.length);
    const max=clip.samples.reduce((m,v)=>Math.max(m,Math.abs(v)),0);
    const scale=.65*(clip.gain??1)/Math.max(.20,max);
    const target=tracks[clip.track];
    for(let i=from;i<to;i++){target[i]+=clip.samples[i-from]*scale;voiceActive[i]=1;}
  }
  // SFX import: đặt đúng vị trí đã tính, không chuẩn hoá lại theo clip giọng nói.
  for(const clip of importedSfxClips){
    const from=Math.round(clip.at*samplesPerFrame), to=Math.min(length,from+clip.samples.length);
    for(let i=from;i<to;i++)tracks.sfx[i]+=clip.samples[i-from]*.8;
  }
  let rnd=365;
  const noise=()=>{rnd=(1664525*rnd+1013904223)>>>0;return rnd/2147483648-1;};
  // Nhạc import: loop cả phim, crossfade ở mối nối, fade in/out hai đầu.
  if(importedMusic){
    const looped=loopAudio(importedMusic,length,0.5);
    const faded=applyFades(looped,1,2);
    tracks.music.set(faded);
  }
  for(const scene of film.shots){
    const from=Math.round(scene.start*samplesPerFrame), to=Math.round((scene.start+scene.frames)*samplesPerFrame);
    const harmonic=scene.music==='soft'?[110,164.81,220]:[55,82.41,116.54];
    if(!importedMusic&&scene.music!=='none')for(let i=from;i<Math.min(to,length);i++){
      const t=i/sampleRate, envelope=Math.min(1,(i-from)/3600,(to-i)/7200);
      const beat=.54+.46*Math.sin(t*.92+Math.sin(t*.26))**2;
      const tone=Math.sin(tau*harmonic[0]*t)*.47+Math.sin(tau*harmonic[1]*t)*.28+Math.sin(tau*harmonic[2]*t)*.22;
      tracks.music[i]+=tone*beat*envelope*.104;
    }
    for(const [k,sound] of scene.sounds.entries()){
      const seq=sound==='step'?[0,.46,.92,1.38]:sound==='knock'?[0,.27,.61]:sound==='heart'?[0,.53,1.15]:sound==='mechanical'?[0,.3,.6]:[0];
      const fx=bySound[sound];
      const entry=sound==='rise'?.65:sound==='ping'?.13:.27+k*.38;
      const target=tracks[trackOfSound(sound)];
      for(const lag of seq){
        const begin=from+Math.round((entry+lag)*sampleRate);
        let smoothed=0;
        for(let j=0;j<fx.seconds*sampleRate && begin+j<Math.min(to,length);j++){
          const t=j/sampleRate,r=t/fx.seconds;
          smoothed=smoothed*.68+noise()*.32;
          const envelope=Math.min(1,r*28)*(sound==='rise'?Math.sin(Math.PI*r):Math.pow(1-r,2));
          const phase=tau*fx.freq*t*(sound==='rise'?1+r:sound==='impact'?1-r*.4:1);
          target[begin+j]+=(Math.sin(phase)*(1-fx.noise)+smoothed*fx.noise)*envelope*fx.gain;
        }
      }
    }
  }
  // Ducking theo giọng nói thật (lời kể + thoại + audio import).
  const duck=config.ducking.enabled
    ?duckingGain(voiceActive,config.ducking.amount,config.ducking.attackSec,config.ducking.releaseSec)
    :null;
  const volumes:Record<AudioTrackName,number>={narration:config.narrationVolume,dialogue:config.dialogueVolume,
    music:config.musicVolume,ambience:config.ambienceVolume,sfx:config.sfxVolume};
  const trackPeaks:Record<AudioTrackName,number>={narration:0,dialogue:0,music:0,ambience:0,sfx:0};
  const mix=new Float32Array(length);
  for(const name of ['narration','dialogue','music','ambience','sfx'] as AudioTrackName[]){
    const track=tracks[name];
    const duckFactor=name==='music'?1:name==='ambience'?.6:name==='sfx'?.5:0;
    for(let i=0;i<length;i++){
      const ducked=duck&&duckFactor?1-(1-duck[i])*duckFactor:1;
      const value=track[i]*volumes[name]*ducked;
      track[i]=value;
      trackPeaks[name]=Math.max(trackPeaks[name],Math.abs(value));
      mix[i]+=value;
    }
  }
  // Đo clipping TRƯỚC khi chuẩn hoá (sau chuẩn hoá đỉnh về 0.87 nên không
  // còn mẫu nào chạm 1.0 — số này cho biết bản trộn gốc có bị vỡ tiếng không).
  const preMeasure=measureAudio(mix);
  const {gain}=normalizeToPeak(mix,0.87);
  const finalMeasure=measureAudio(mix);
  const report:MixReport={
    ...finalMeasure, trackPeaks, warnings:[],
    clippedSamples:preMeasure.clippedSamples, clippedSec:preMeasure.clippedSec,
  };
  if(preMeasure.clippedSamples>0)report.warnings.push(`Bản trộn gốc có ${preMeasure.clippedSamples} mẫu chạm ngưỡng vỡ tiếng (${preMeasure.clippedSec.toFixed(2)}s) — đã chuẩn hoá đỉnh về 0.87 để không vỡ tiếng, nhưng nên giảm volume track thoại/nhạc.`);
  if(finalMeasure.silenceRatio>0.25)report.warnings.push(`Phim im lặng ${(finalMeasure.silenceRatio*100).toFixed(0)}% thời lượng — kiểm tra lại xem có cảnh nào thiếu lời thoại hoặc nhạc không.`);
  if(gain!==1)report.warnings.push(`Đã chuẩn hoá âm lượng (gain ${gain.toFixed(2)}) để đỉnh về −1.2 dBFS.`);
  return {mix,report};
}

export function subtitles(film:Film){
  return toSrt(film.shots.flatMap(s=>s.cues));
}
export function subtitlesVtt(film:Film){
  return toVtt(film.shots.flatMap(s=>s.cues));
}
