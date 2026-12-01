
import {bundle} from '@remotion/bundler';
import {makeCancelSignal,renderMedia,selectComposition} from '@remotion/renderer';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir,rename,rm,stat,writeFile,readdir,readFile} from 'node:fs/promises';
import {inflateSync,deflateSync} from 'node:zlib';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {root,saveJson} from './io.ts';
import {assess,fps} from './schema.ts';
import type {Film} from './schema.ts';
import {subtitles,subtitlesVtt} from './audio.ts';
import {speechNotice} from './voice.ts';
import {buildAssetLicenses,captionFileText,generateMetadata,hashtagsFileText,pickCoverFrameSeconds} from './export.ts';
import type {ProfileCheck} from './export.ts';
import type {ProductionManifest} from './manifest.ts';
import {lookupSegment,storeSegment} from './incremental.ts';
import type {RenderPlan,RenderSettings} from './incremental.ts';
import {machineProfile,probeEncoders,resolvePreviewEncoder} from './machine.ts';
import type {PreviewEncoder} from './machine.ts';

const platform=process.platform==='win32'?'win32-x64-msvc':process.platform+'-'+process.arch+'-gnu';
const compositor=join(root,'node_modules','@remotion','compositor-'+platform);
const suffix=process.platform==='win32'?'.exe':'';
const ffmpeg=process.env.TWIST_FFMPEG??join(compositor,'ffmpeg'+suffix);
const ffprobe=process.env.TWIST_FFPROBE??join(compositor,'ffprobe'+suffix);
const browserCandidates=[
  process.env.TWIST_CHROME,
  process.env.PROGRAMFILES&&join(process.env.PROGRAMFILES,'Google','Chrome','Application','chrome.exe'),
  process.env['ProgramFiles(x86)']&&join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),
  process.env.LOCALAPPDATA&&join(process.env.LOCALAPPDATA,'Google','Chrome','Application','chrome.exe')
];
const browserExecutable=browserCandidates.find((file):file is string=>Boolean(file&&existsSync(file)));
export const rendererStatus=()=>({ready:Boolean(browserExecutable&&existsSync(ffmpeg)&&existsSync(ffprobe)),
  browser:browserExecutable?.includes('msedge')?'Microsoft Edge':browserExecutable?'Chrome / Chromium':null});

/**
 * Số luồng dựng khung — lấy từ hồ sơ máy (src/machine.ts, Phase J).
 * Mặc định cho i5-12400F (6 nhân/12 luồng): 8, chừa luồng cho hệ thống +
 * FFmpeg + Edge TTS. Đặt TWIST_CONCURRENCY để ép một giá trị khác (1–16).
 * Đọc env mỗi lần gọi để test và đổi giữa chừng được.
 */
export function renderConcurrency():number{
  return machineProfile().concurrency;
}

/**
 * Encoder cho bước hạ độ phân giải bản preview 540×960 (Phase J).
 * Mặc định libx264. Chỉ dùng NVENC khi người dùng đặt
 * TWIST_PREVIEW_ENCODER=h264_nvenc VÀ ffmpeg liệt kê được h264_nvenc —
 * thiếu một trong hai thì về libx264 + cảnh báo một lần vào nhật ký.
 * NVENC chưa kiểm chứng trên máy RTX 3050 nên không bật mặc định, và chỉ
 * ảnh hưởng bản preview — bản final luôn dùng libx264.
 */
let previewEncoderCache:Promise<PreviewEncoder>|undefined;
export async function previewEncoder():Promise<PreviewEncoder>{
  previewEncoderCache??=(async()=>{
    const profile=machineProfile();
    if(!profile.previewEncoderRequested)return 'libx264';
    const chosen=resolvePreviewEncoder(profile.previewEncoder,await probeEncoders(ffmpeg));
    if(chosen==='libx264')console.warn('[Twist] Đã xin NVENC (TWIST_PREVIEW_ENCODER=h264_nvenc) nhưng ffmpeg không có encoder h264_nvenc — dùng libx264 cho bản preview.');
    return chosen;
  })();
  return previewEncoderCache;
}

/** Chạy fn trên items với tối đa `size` tác vụ cùng lúc, giữ nguyên thứ tự. */
async function mapPool<T,R>(items:readonly T[],size:number,fn:(item:T,index:number)=>Promise<R>):Promise<R[]>{
  const results=new Array<R>(items.length);
  let next=0;
  const workers=Array.from({length:Math.max(1,Math.min(size,items.length))},async()=>{
    while(next<items.length){
      const index=next++;
      results[index]=await fn(items[index],index);
    }
  });
  await Promise.all(workers);
  return results;
}

export function command(executable:string,args:string[],signal?:AbortSignal):Promise<{out:Buffer;err:string}>{
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,args,{windowsHide:true,signal});
    let err='';const out:Buffer[]=[];
    child.stdout.on('data',chunk=>out.push(chunk));
    child.stderr.on('data',chunk=>{err=(err+String(chunk)).slice(-12000);});
    child.once('error',reject);
    child.once('close',code=>code===0?resolve({out:Buffer.concat(out),err}):reject(Error(executable.split(/[\\/]/).at(-1)+' '+code+' · '+err.trim().slice(-1250))));
  });
}
let bundleUrl:Promise<string>|undefined;
/**
 * Chất lượng mã hoá theo hồ sơ render (Phase G): preview crf 23 (xem nhanh),
 * chuẩn crf 19, cao crf 17. 60fps chỉ đi với chất lượng cao (manifest đã chặn
 * ở createManifest) — tốn gấp đôi thời gian dựng nên không bật bừa.
 */
export function crfForQuality(quality:'preview'|'standard'|'high',previewOnly:boolean):number{
  return previewOnly?23:quality==='high'?17:19;
}

/**
 * 3 preset xuất — tham số thật mà renderEpisode đang dùng (không phải tên
 * gọi suông): 1080×1920, 9:16, H.264, AAC 48 kHz, yuv420p, fast-start.
 * Preview là bản 540×960 CRF 23 để xem nhanh; 60fps chỉ có ở preset cao
 * và chỉ bật khi có lý do (chuyển động nhanh), xem ghi chú từng preset.
 */
export const EXPORT_PRESETS=[
  {id:'preview',name:'Preview nhanh',width:1080,height:1920,fps:30,codec:'h264',crf:23,x264Preset:'veryfast',
    note:'Bản xem trước 540×960, CRF 23 — dựng nhanh để kiểm tra nội dung, không dùng đăng.'},
  {id:'standard',name:'Chuẩn TikTok',width:1080,height:1920,fps:30,codec:'h264',crf:19,x264Preset:'veryfast',
    note:'Mặc định: 1080×1920, 30fps, H.264, AAC 48 kHz, yuv420p, fast-start. Đủ cho hầu hết phim.'},
  {id:'high',name:'Chất lượng cao',width:1080,height:1920,fps:30,codec:'h264',crf:17,x264Preset:'veryfast',
    note:'CRF 17, dung lượng lớn hơn. Bật 60fps chỉ khi phim có chuyển động nhanh (chạy, đánh nhau) — 60fps không thêm chi tiết cho cảnh tĩnh.'},
] as const;
export async function renderEpisode(film:Film,dir:string,previewOnly:boolean,progress:(value:number)=>void,signal:AbortSignal,quality:'preview'|'standard'|'high'='standard'){
  if(!rendererStatus().ready)throw Error('Bộ dựng cần Chrome hoặc Edge và FFmpeg đi kèm.');
  await mkdir(dir,{recursive:true});
  bundleUrl??=bundle({entryPoint:join(root,'src','remotion.tsx')}).catch(error=>{bundleUrl=undefined;throw error;});
  const serveUrl=await bundleUrl;
  signal.throwIfAborted();
  const inputProps={film};
  const cancel=makeCancelSignal();
  const onAbort=()=>cancel.cancel();
  signal.addEventListener('abort',onAbort,{once:true});
  const out=join(dir,'render-video.mp4'), final=join(dir,previewOnly?'preview.mp4':'final.mp4');
  try{
    const composition=await selectComposition({serveUrl,id:'TwistFilm',inputProps,browserExecutable,logLevel:'error'});
    signal.throwIfAborted();
    // 60fps: composition gốc tính theo 30fps — nhân đôi số khung và đặt fps
    // 60; remotion.tsx tự quy frame về thang 30fps nên chuyển động, camera,
    // phụ đề chạy đúng tốc độ. Thời lượng giây không đổi.
    const fpsOut=film.fps??30;
    const outComposition=fpsOut===60?{...composition,fps:60,durationInFrames:composition.durationInFrames*2}:composition;
    await renderMedia({serveUrl,composition:outComposition,inputProps,browserExecutable,codec:'h264',muted:true,
      outputLocation:out,scale:previewOnly?.5:1,concurrency:renderConcurrency(),crf:crfForQuality(quality,previewOnly),x264Preset:'veryfast',
      jpegQuality:85,logLevel:'error',cancelSignal:cancel.cancelSignal,
      onProgress:({progress:value})=>progress(Math.max(0,Math.min(99,Math.floor(value*100))))});
    await muxVideo(film,dir,out,previewOnly,quality,signal);
    progress(100);
  } finally {
    signal.removeEventListener('abort',onAbort);
    for(const name of ['render-video.mp4','mux.part.mp4','preview.part.mp4'])await rm(join(dir,name),{force:true}).catch(()=>{});
  }
  return final;
}

/**
 * Ghép tiếng (mix.wav trong dir) vào video câm + fast-start, rồi làm bản
 * preview 540×960 khi dựng bản final. Dùng chung cho dựng toàn phim và
 * dựng tăng dần (video đầu vào có thể là file ghép từ các segment).
 */
async function muxVideo(film:Film,dir:string,videoIn:string,previewOnly:boolean,quality:'preview'|'standard'|'high',signal:AbortSignal){
  const final=join(dir,previewOnly?'preview.mp4':'final.mp4');
  await command(ffmpeg,['-hide_banner','-loglevel','error','-y','-i',videoIn,'-i',join(dir,'mix.wav'),'-c:v','copy','-c:a','aac','-t',String(film.frames/fps),'-b:a','128k','-ar','48000','-movflags','+faststart',join(dir,'mux.part.mp4')],signal);
  await rename(join(dir,'mux.part.mp4'),final);
  if(!previewOnly){
    // Bản xem trước 540x960 được mã hoá lại từ bản Full HD. Trước đây ép
    // threads=2; giờ dùng chung số luồng CPU để bước này không thành nút cổ chai.
    // Encoder mặc định libx264; NVENC chỉ khi xin rõ + ffmpeg có encoder đó
    // (Phase J — chưa kiểm chứng trên RTX 3050, chỉ ảnh hưởng bản preview).
    const encoder=await previewEncoder();
    const qualityArgs=encoder==='h264_nvenc'?['-cq','24','-preset','p4']:['-crf','24','-preset','veryfast'];
    await command(ffmpeg,['-hide_banner','-loglevel','error','-y','-i',final,'-vf','scale=540:960','-c:v',encoder,'-threads',String(renderConcurrency()),...qualityArgs,'-c:a','copy','-movflags','+faststart',join(dir,'preview.part.mp4')],signal);
    await rename(join(dir,'preview.part.mp4'),join(dir,'preview.mp4'));
  }
}

// --- Render tăng dần theo segment (Phase H) ---------------------------------------
// Mỗi cảnh dựng thành một segment MP4 riêng (frameRange của Remotion), lưu
// trong cache theo hash nội dung. Lần sau chỉ dựng lại cảnh đã đổi, các
// segment còn lại dùng lại từ cache rồi ghép bằng ffmpeg concat demuxer.
// Segment nào cũng bắt đầu bằng keyframe (mỗi lần render là một lần mã hoá
// riêng) nên ghép bằng -c copy được; nếu ghép lỗi thì caller dựng lại toàn phim.

/** Dựng một cảnh thành file MP4 riêng (muted, đúng fps/crf của preset). */
async function renderSceneSegment(serveUrl:string,film:Film,shot:Film['shots'][number],quality:'preview'|'standard'|'high',previewOnly:boolean,outFile:string,signal:AbortSignal){
  const inputProps={film};
  const cancel=makeCancelSignal();
  const onAbort=()=>cancel.cancel();
  signal.addEventListener('abort',onAbort,{once:true});
  try{
    const composition=await selectComposition({serveUrl,id:'TwistFilm',inputProps,browserExecutable,logLevel:'error'});
    signal.throwIfAborted();
    const fpsOut=film.fps??30;
    const scale=fpsOut/30;
    const outComposition=fpsOut===60?{...composition,fps:60,durationInFrames:composition.durationInFrames*2}:composition;
    const frameRange:[number,number]=[Math.round(shot.start*scale),Math.round((shot.start+shot.frames)*scale)-1];
    await renderMedia({serveUrl,composition:outComposition,inputProps,browserExecutable,codec:'h264',muted:true,
      outputLocation:outFile,scale:previewOnly?.5:1,concurrency:renderConcurrency(),crf:crfForQuality(quality,previewOnly),x264Preset:'veryfast',
      jpegQuality:85,logLevel:'error',cancelSignal:cancel.cancelSignal,frameRange});
  } finally {
    signal.removeEventListener('abort',onAbort);
  }
}

/** Ghép các segment (cùng codec/tham số) thành một video, kiểm tra thời lượng sau ghép. */
export async function concatSegments(files:string[],outFile:string,expectedSec:number,signal?:AbortSignal):Promise<void>{
  const listFile=join(tmpdir(),'twist-concat-'+randomUUID()+'.txt');
  await writeFile(listFile,files.map(f=>`file '${f.replace(/'/g,"'\\''")}'`).join('\n'),'utf8');
  try{
    await command(ffmpeg,['-hide_banner','-loglevel','error','-y','-f','concat','-safe','0','-i',listFile,'-c','copy',outFile],signal);
    const probe=JSON.parse((await probeStream(outFile,signal ?? new AbortController().signal)).out.toString());
    const duration=Number(probe.format.duration);
    if(!Number.isFinite(duration)||Math.abs(duration-expectedSec)>.3){
      throw Error(`Ghép segment xong thời lượng ${duration}s, kỳ vọng ${expectedSec.toFixed(2)}s — có thể segment thiếu hoặc lệch.`);
    }
  } finally {
    await rm(listFile,{force:true}).catch(()=>{});
  }
}

export interface IncrementalResult {reused: number; rendered: number; segmentFiles: string[]}

/**
 * Dựng tăng dần: cảnh nào có segment trong cache thì dùng lại, cảnh nào chưa
 * có thì dựng segment mới rồi lưu vào cache. Chỉ dùng cho bản final
 * (preview luôn dựng toàn phim cho đơn giản). Trả về final.mp4 trong dir.
 * Lỗi ở bước ghép segment thì throw để caller dựng lại toàn phim.
 */
export async function renderEpisodeIncremental(film:Film,dir:string,plan:RenderPlan,settings:RenderSettings,progress:(value:number)=>void,signal:AbortSignal):Promise<{final:string;result:IncrementalResult}>{
  if(!rendererStatus().ready)throw Error('Bộ dựng cần Chrome hoặc Edge và FFmpeg đi kèm.');
  await mkdir(dir,{recursive:true});
  bundleUrl??=bundle({entryPoint:join(root,'src','remotion.tsx')}).catch(error=>{bundleUrl=undefined;throw error;});
  const serveUrl=await bundleUrl;
  signal.throwIfAborted();
  const out=join(dir,'render-video.mp4'), final=join(dir,'final.mp4');
  const toRender=plan.scenes.filter(s=>!s.cached);
  const segmentFiles:string[]=[];
  let done=0;
  try{
    for(const scene of plan.scenes){
      const shot=film.shots.find(s=>s.id===scene.sceneId);
      if(!shot)throw Error('Không tìm thấy cảnh '+scene.sceneId+' khi dựng tăng dần.');
      if(scene.cached){
        const cached=await lookupSegment(scene.hash);
        if(cached){segmentFiles.push(cached);done++;progress(Math.floor(done/plan.scenes.length*90));continue;}
        // Segment trong cache vừa mất giữa chừng (người dùng xoá tay) — dựng lại.
      }
      const tmp=join(tmpdir(),'twist-segment-'+randomUUID()+'.mp4');
      await renderSceneSegment(serveUrl,film,shot,settings.quality,false,tmp,signal);
      segmentFiles.push(await storeSegment(scene.hash,scene.sceneId,shot.frames,tmp));
      done++;
      progress(Math.floor(done/plan.scenes.length*90));
    }
    await concatSegments(segmentFiles,out,film.frames/fps,signal);
    await muxVideo(film,dir,out,false,settings.quality,signal);
    progress(100);
  } finally {
    for(const name of ['render-video.mp4','mux.part.mp4','preview.part.mp4'])await rm(join(dir,name),{force:true}).catch(()=>{});
  }
  return {final,result:{reused:plan.reused,rendered:toRender.length,segmentFiles}};
}
const probeStream=(file:string,signal:AbortSignal)=>command(ffprobe,['-v','error','-show_format','-show_streams','-of','json',file],signal);
export async function verifyMedia(file:string,film:Film,audio:{peakDb:number;spokenClips:number},previewOnly:boolean,signal:AbortSignal){
  const metadata=JSON.parse((await probeStream(file,signal)).out.toString());
  const video=metadata.streams.find((s:{codec_type:string})=>s.codec_type==='video');
  const sound=metadata.streams.find((s:{codec_type:string})=>s.codec_type==='audio');
  const duration=Number(metadata.format.duration);
  const dim=previewOnly?[540,960]:[1080,1920];
  const actual=await command(ffmpeg,['-v','error','-threads',String(renderConcurrency()),'-i',file,'-vf','scale=16:28','-r','4','-pix_fmt','rgb24','-c:v','rawvideo','-f','image2pipe','-an','-'],signal);
  const slice=16*28*3, frames=Math.floor(actual.out.length/slice);
  let black=0,motion=0;
  // Thống kê từng mẫu 4fps (Phase H): độ sáng trung bình + chênh lệch với
  // mẫu trước — QC dùng để phát hiện frame đứng yên / video quá tối.
  const brightness:number[]=[], frameDiff:number[]=[];
  let frozenRun=0, longestFrozen=0;
  for(let i=0;i<frames;i++){
    const offset=i*slice;let lit=0,difference=0,total=0;
    for(let j=0;j<slice;j++){
      const value=actual.out[offset+j];
      total+=value;
      if(value>25)lit++;
      if(i>0)difference+=Math.abs(value-actual.out[offset-slice+j]);
    }
    brightness.push(Math.round(total/slice*10)/10);
    const diff=i>0?Math.round(difference/slice*100)/100:0;
    frameDiff.push(diff);
    if(lit/slice<.03)black++;
    if(difference/slice>.45)motion++;
    // Đứng yên = chênh lệch trung bình < 0,5/255 giữa 2 mẫu liên tiếp.
    if(i>0&&diff<.5){frozenRun++;longestFrozen=Math.max(longestFrozen,frozenRun);}
    else frozenRun=0;
  }
  const meanBrightness=frames?Math.round(brightness.reduce((n,v)=>n+v,0)/frames*10)/10:0;
  const pcm=await command(ffmpeg,['-v','error','-i',file,'-vn','-c:a','pcm_s16le','-ac','1','-ar','22050','-f','wav','-'],signal);
  const audioStart=pcm.out.indexOf(Buffer.from('data'),12)+8;
  let encodedPeak=0, encodedActive=0;
  for(let i=audioStart;i<pcm.out.length-1;i+=2){
    const amplitude=Math.abs(pcm.out.readInt16LE(i))/32768;
    encodedPeak=Math.max(encodedPeak,amplitude);
    if(amplitude>.012)encodedActive++;
  }
  const encodedPeakDb=20*Math.log10(Math.max(.00001,encodedPeak));
  const cueCount=film.shots.flatMap(s=>s.cues).length;
  const expectsSpeech=film.story.scenes.some(s=>s.narration.trim()||s.dialogue.length);
  const targets=film.shots.every(s=>s.cues.every(c=>c.start>=s.start&&c.end<=s.start+s.frames&&c.end>c.start));
  const checks={mp4:(await stat(file)).size>0&&String(metadata.format.format_name).includes('mp4'),
    h264:video?.codec_name==='h264',dimensions:video?.width===dim[0]&&video?.height===dim[1]&&dim[0]*16===dim[1]*9,
    fps:video?.avg_frame_rate===((film.fps??30)+'/1'),duration:Math.abs(duration-film.frames/fps)<.12,
    aac:sound?.codec_name==='aac',audioMeasured:!expectsSpeech||audio.spokenClips>0,
    peak:audio.peakDb<-.5&&encodedPeakDb<-.15,voiceSignal:!expectsSpeech||encodedActive>2205,subtitles:targets&&(!expectsSpeech||cueCount>0),decodedFrames:frames>0&&!actual.err.trim(),
    noUnintendedBlack:black===0,motionPresent:motion>Math.max(1,frames*.10)};
  return {pass:Object.values(checks).every(Boolean),checks,width:video?.width,height:video?.height,duration,
    fps:video?.avg_frame_rate,durationExpected:film.frames/fps,peakDbPreEncode:audio.peakDb,
    encodedPeakDb,spokenClips:audio.spokenClips,cueCount,samples:frames,blackSamples:black,movingSamples:motion,
    brightness,frameDiff,longestFrozenSec:Math.round(longestFrozen/4*10)/10,meanBrightness,
    artistic:assess(film.story)};
}
export async function contactFrames(file:string,film:Film,dir:string,signal:AbortSignal):Promise<string|null>{
  const path=join(dir,'frames');await mkdir(path,{recursive:true});
  const extract=async(at:number,out:string)=>command(ffmpeg,['-hide_banner','-loglevel','error','-y','-ss',String(at),'-i',file,
    '-frames:v','1','-vf','scale=540:960','-threads','1',out],signal);
  // Trước đây trích từng khung nối tiếp nhau (6 cảnh = 6 lần gọi ffmpeg).
  // Các khung độc lập nhau nên trích song song, giới hạn theo hồ sơ máy
  // (Phase J: mặc định 4) để không tranh CPU với bước dựng.
  const jobs=film.shots.map(shot=>{
    const first=shot.cues[0];
    const frame=first?first.start+Math.floor((first.end-first.start)/2):shot.start+Math.floor(shot.frames*.45);
    return {at:frame/fps,out:join(path,shot.id+'.png')};
  });
  await mapPool(jobs,machineProfile().contactPool,job=>extract(job.at,job.out));
  await extract((film.shots[0].start+Math.round(film.shots[0].frames*.47))/fps,join(dir,'thumbnail.png'));
  // Contact sheet (Phase G): ghép các khung đại diện thành một ảnh lưới để
  // xem nhanh bố cục cả phim. FFmpeg đi kèm không có bộ lọc tile/xstack nên
  // ghép bằng Node: giải mã từng PNG ra RGB thô, xếp lưới, mã hoá lại PNG.
  return buildContactSheet(dir,signal);
}

/** Mã hoá ảnh RGB24 thành PNG (filter 0 mọi dòng). Dùng cho contact sheet —
 *  FFmpeg đi kèm thiếu cả muxer/demuxer rawvideo nên không qua ffmpeg được. */
const PNG_CRC_TABLE:Uint32Array=(()=>{
  const table=new Uint32Array(256);
  for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;table[n]=c>>>0;}
  return table;
})();
function pngCrc32(buffer:Buffer):number{
  let crc=0xffffffff;
  for(const byte of buffer)crc=PNG_CRC_TABLE[(crc^byte)&0xff]^(crc>>>8);
  return (crc^0xffffffff)>>>0;
}
function pngChunk(type:string,data:Buffer):Buffer{
  const length=Buffer.alloc(4);length.writeUInt32BE(data.length);
  const typeBuf=Buffer.from(type,'ascii');
  const crc=Buffer.alloc(4);crc.writeUInt32BE(pngCrc32(Buffer.concat([typeBuf,data])));
  return Buffer.concat([length,typeBuf,data,crc]);
}
export function encodePngRgb(rgb:Buffer,width:number,height:number):Buffer{
  const ihdr=Buffer.alloc(13);
  ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);
  ihdr[8]=8;ihdr[9]=2;ihdr[10]=0;ihdr[11]=0;ihdr[12]=0;
  const stride=width*3;
  const raw=Buffer.alloc(height*(1+stride));
  for(let y=0;y<height;y++){raw[y*(1+stride)]=0;rgb.copy(raw,y*(1+stride)+1,y*stride,(y+1)*stride);}
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),
    pngChunk('IHDR',ihdr),pngChunk('IDAT',deflateSync(raw)),pngChunk('IEND',Buffer.alloc(0))]);
}

/**
 * Giải mã PNG 8-bit không interlace ra RGB24.
 * FFmpeg đi kèm không có muxer rawvideo nên không xuất pixel thô được —
 * giải mã bằng Node (zlib inflate + gỡ filter PNG). Hỗ trợ color type
 * 0 (xám), 2 (RGB), 3 (palette), 4 (xám+alpha), 6 (RGBA).
 */
export function decodePngToRgb(buffer:Buffer):{width:number;height:number;rgb:Buffer}{
  if(buffer.length<8||buffer.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Không phải file PNG.');
  let offset=8,width=0,height=0,bitDepth=0,colorType=0,interlace=0;
  const idat:Buffer[]=[];
  let palette:Buffer|null=null;
  while(offset+8<=buffer.length){
    const length=buffer.readUInt32BE(offset);
    const type=buffer.toString('ascii',offset+4,offset+8);
    const data=buffer.subarray(offset+8,offset+8+length);
    if(type==='IHDR'){width=data.readUInt32BE(0);height=data.readUInt32BE(4);bitDepth=data[8];colorType=data[9];interlace=data[12];}
    else if(type==='PLTE')palette=Buffer.from(data);
    else if(type==='IDAT')idat.push(Buffer.from(data));
    else if(type==='IEND')break;
    offset+=12+length;
  }
  if(!width||!height)throw Error('PNG thiếu IHDR.');
  if(bitDepth!==8)throw Error('Chỉ đọc được PNG 8-bit.');
  if(interlace!==0)throw Error('Không đọc được PNG interlace.');
  const channels=colorType===0?1:colorType===2?3:colorType===3?1:colorType===4?2:colorType===6?4:0;
  if(!channels)throw Error('PNG color type '+colorType+' chưa được hỗ trợ.');
  if(colorType===3&&!palette)throw Error('PNG palette thiếu bảng màu PLTE.');
  const raw=inflateSync(Buffer.concat(idat));
  const stride=width*channels;
  const out=Buffer.alloc(height*stride);
  const paeth=(a:number,b:number,c:number)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
  let p=0;
  for(let y=0;y<height;y++){
    const filter=raw[p++];
    const cur=raw.subarray(p,p+stride);p+=stride;
    const prev=y>0?out.subarray((y-1)*stride,y*stride):null;
    const recon=out.subarray(y*stride,(y+1)*stride);
    for(let x=0;x<stride;x++){
      const a=x>=channels?recon[x-channels]:0;
      const b=prev?prev[x]:0;
      const c=prev&&x>=channels?prev[x-channels]:0;
      const v=cur[x];
      recon[x]=filter===0?v:filter===1?(v+a)&0xff:filter===2?(v+b)&0xff:filter===3?(v+((a+b)>>1))&0xff:filter===4?(v+paeth(a,b,c))&0xff:(()=>{throw Error('PNG filter '+filter+' không hợp lệ.');})();
    }
  }
  const rgb=Buffer.alloc(width*height*3);
  for(let i=0;i<width*height;i++){
    const s=i*channels;
    if(colorType===2||colorType===6){rgb[i*3]=out[s];rgb[i*3+1]=out[s+1];rgb[i*3+2]=out[s+2];}
    else if(colorType===0||colorType===4){rgb[i*3]=rgb[i*3+1]=rgb[i*3+2]=out[s];}
    else{const idx=out[s]*3;rgb[i*3]=palette![idx];rgb[i*3+1]=palette![idx+1];rgb[i*3+2]=palette![idx+2];}
  }
  return {width,height,rgb};
}

/** Thu nhỏ ảnh RGB về kích thước đích bằng lấy mẫu gần nhất (540×960 → 270×480 là đúng tỉ lệ 2:1). */
function resizeRgb(rgb:Buffer,width:number,height:number,targetW:number,targetH:number):Buffer{
  const out=Buffer.alloc(targetW*targetH*3);
  for(let y=0;y<targetH;y++){
    const sy=Math.min(height-1,Math.floor(y*height/targetH));
    for(let x=0;x<targetW;x++){
      const sx=Math.min(width-1,Math.floor(x*width/targetW));
      const s=(sy*width+sx)*3,d=(y*targetW+x)*3;
      out[d]=rgb[s];out[d+1]=rgb[s+1];out[d+2]=rgb[s+2];
    }
  }
  return out;
}

/**
 * Ghép các khung trong frames/ thành contact-sheet.png (lưới tối đa 3 cột,
 * mỗi ô 270×480). FFmpeg đi kèm không có bộ lọc tile/xstack và không có
 * muxer/demuxer rawvideo nên ghép hoàn toàn bằng Node: giải mã PNG ra RGB,
 * xếp lưới, mã hoá lại PNG. Lỗi ở bước này không làm hỏng cả phim — trả
 * cảnh báo để ghi vào nhật ký job thay vì throw.
 */
export async function buildContactSheet(dir:string,signal?:AbortSignal):Promise<string|null>{
  try{
    const framesDir=join(dir,'frames');
    const names=(await readdir(framesDir).catch(()=>[] as string[])).filter(n=>n.toLowerCase().endsWith('.png')).sort();
    if(!names.length)return 'Không có khung đại diện để làm contact sheet.';
    const cellW=270,cellH=480,cols=Math.min(3,names.length),rows=Math.ceil(names.length/cols);
    const width=cols*cellW,height=rows*cellH;
    const decode=async(name:string):Promise<Buffer>=>{
      const decoded=decodePngToRgb(await readFile(join(framesDir,name)));
      return resizeRgb(decoded.rgb,decoded.width,decoded.height,cellW,cellH);
    };
    const raws=await mapPool(names,machineProfile().contactPool,decode);
    const grid=Buffer.alloc(width*height*3,16);
    // Nền #101222 cho ô trống (khung thiếu).
    for(let i=0;i<grid.length;i+=3){grid[i]=16;grid[i+1]=18;grid[i+2]=34;}
    raws.forEach((raw,index)=>{
      const col=index%cols,row=Math.floor(index/cols);
      for(let y=0;y<cellH;y++){
        const srcStart=y*cellW*3,dstStart=((row*cellH+y)*width+col*cellW)*3;
        raw.copy(grid,dstStart,srcStart,srcStart+cellW*3);
      }
    });
    await writeFile(join(dir,'contact-sheet.png'),encodePngRgb(grid,width,height));
    return null;
  }catch(error){
    return 'Không làm được contact sheet: '+(error instanceof Error?error.message:String(error));
  }
}

/**
 * Tìm ffmpeg có bộ lọc drawtext (để vẽ chữ lên cover). FFmpeg đi kèm
 * Remotion là bản tối giản, không có drawtext — cần ffmpeg đầy đủ trong PATH
 * (vd /usr/bin/ffmpeg trên Linux) hoặc đặt TWIST_DRAWTEXT_FFMPEG. Trả null
 * khi không có — cover khi đó chỉ có ảnh khung, không lỗi cả phim.
 */
export async function findDrawtextFfmpeg():Promise<string|null>{
  const candidates=[process.env.TWIST_DRAWTEXT_FFMPEG,'ffmpeg'].filter(Boolean) as string[];
  for(const candidate of candidates){
    try{
      const {out}=await command(candidate,['-h','filter=drawtext']);
      if(!out.toString().includes('Unknown filter'))return candidate;
    }catch{/* không có ffmpeg này, thử cái khác */}
  }
  return null;
}

/** Font mặc định để vẽ chữ lên cover khi người dùng không chọn font trong Thư viện. */
export function defaultCoverFontFile():string|null{
  const candidates=process.platform==='win32'
    ?[join(process.env.SystemRoot??'C:\\Windows','Fonts','arial.ttf')]
    :['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf','/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf'];
  return candidates.find(file=>existsSync(file))??null;
}

export interface CoverOptions{
  videoFile:string; outFile:string; frameSeconds:number;
  title?:string; fontFile?:string; color?:string; position?:'top'|'center'|'bottom';
  signal?:AbortSignal;
}

/**
 * Tạo cover.png 1080×1920 từ một khung của video. Khung trích ở đúng độ
 * phân giải 1080×1920 (không upscale từ thumbnail 540×960 — không claim
 * thêm chi tiết thật). Tiêu đề chỉ vẽ được khi có ffmpeg đầy đủ (drawtext);
 * không có thì cover chỉ có ảnh khung và trả cảnh báo rõ ràng.
 */
export async function buildCover(opts:CoverOptions):Promise<{withTitle:boolean;warning?:string}>{
  const title=(opts.title??'').trim();
  await command(ffmpeg,['-hide_banner','-loglevel','error','-y','-ss',String(Math.max(0,opts.frameSeconds)),'-i',opts.videoFile,
    '-frames:v','1','-vf','scale=1080:1920','-c:v','png',opts.outFile],opts.signal);
  if(!title)return {withTitle:false};
  const drawtext=await findDrawtextFfmpeg();
  if(!drawtext)return {withTitle:false,warning:'Không vẽ được chữ lên cover vì FFmpeg đi kèm thiếu bộ lọc drawtext — cover chỉ có ảnh khung. Dùng Cover editor trong Studio (vẽ bằng trình duyệt) hoặc đặt TWIST_DRAWTEXT_FFMPEG trỏ tới ffmpeg đầy đủ để có chữ.'};
  const fontFile=opts.fontFile&&existsSync(opts.fontFile)?opts.fontFile:defaultCoverFontFile();
  if(!fontFile)return {withTitle:false,warning:'Không tìm thấy font chữ để vẽ tiêu đề lên cover — cover chỉ có ảnh khung.'};
  const tmp=join(tmpdir(),'twist-cover-'+randomUUID()+'.txt');
  await writeFile(tmp,title,'utf8');
  // drawtext đọc chữ từ file để khỏi escape dấu tiếng Việt, dấu hai chấm,
  // dấu nháy. Vị trí chữ: trên 10%, giữa, dưới 78% (tránh vùng caption TikTok).
  const y=opts.position==='top'?'h*0.10':opts.position==='center'?'(h-text_h)/2':'h*0.78';
  const fontArg=fontFile.replace(/\\/g,'/').replace(/:/g,'\\:').replace(/'/g,"\\'");
  try{
    await command(drawtext,['-hide_banner','-loglevel','error','-y','-i',opts.outFile,
      '-vf',`drawtext=fontfile='${fontArg}':textfile='${tmp.replace(/\\/g,'/')}':fontsize=64:fontcolor=${opts.color??'#FFFFFF'}:box=1:boxcolor=black@0.45:boxborderw=24:x=(w-text_w)/2:y=${y}`,
      '-frames:v','1','-c:v','png',opts.outFile+'.titled.png'],opts.signal);
    await rename(opts.outFile+'.titled.png',opts.outFile);
    return {withTitle:true};
  }catch(error){
    await rm(opts.outFile+'.titled.png',{force:true}).catch(()=>{});
    return {withTitle:false,warning:'Vẽ chữ lên cover lỗi: '+(error instanceof Error?error.message:String(error))+' — cover chỉ có ảnh khung.'};
  }finally{
    await rm(tmp,{force:true}).catch(()=>{});
  }
}

export interface SavePackageOptions{
  manifest?: ProductionManifest;
  profileCheck?: ProfileCheck;
  renderInfo?: Record<string, unknown>;
}

/**
 * Gói xuất đầy đủ cho một phim (Phase G). File nào đã có từ các phase trước
 * thì giữ nguyên tên và định dạng; file mới: script.md, story.json,
 * production-manifest.json, tiktok-caption.txt, hashtags.txt,
 * asset-licenses.json, render-info.json. cover.png và contact-sheet.png
 * được tạo ở bước riêng trong queue (cần file MP4 đã dựng xong).
 */
export async function savePackage(film:Film,dir:string,imported:boolean,opts:SavePackageOptions={}){
  const s=film.story;
  const meta=generateMetadata(s,{profile:opts.manifest?.render.profile ?? 'tiktok-discovery',
    seriesName:opts.manifest?.series.name, episodeNumber:opts.manifest?.series.episode});
  const titleOptions=meta.titles;
  await writeFile(join(dir,'subtitles.srt'),subtitles(film),'utf8');
  await writeFile(join(dir,'subtitles.vtt'),subtitlesVtt(film),'utf8');
  if(film.mixReport)await saveJson(join(dir,'audio-report.json'),{...film.mixReport,voiceProvider:film.voiceProvider});
  await writeFile(join(dir,'script.txt'),[s.title,s.premise,...s.scenes.map((item,i)=>[String(i+1)+' · '+item.id,item.visual,item.narration,...item.dialogue.map(line=>line.speaker+' — '+line.text)].filter(Boolean).join('\n'))].join('\n\n'),'utf8');
  await writeFile(join(dir,'script.md'),['# '+s.title,'',s.premise,'',
    ...s.scenes.flatMap((item,i)=>['## Cảnh '+(i+1)+' · '+item.id+' ('+item.location+', '+item.shot+', '+item.seconds+'s)',
      item.visual?('> '+item.visual):'',item.narration,
      ...item.dialogue.map(line=>'**'+line.speaker+':** '+line.text),'']),
  ].join('\n'),'utf8');
  await saveJson(join(dir,'story.json'),s);
  if(opts.manifest)await saveJson(join(dir,'production-manifest.json'),opts.manifest);
  await writeFile(join(dir,'tiktok-caption.txt'),captionFileText(meta),'utf8');
  await writeFile(join(dir,'hashtags.txt'),hashtagsFileText(meta),'utf8');
  await saveJson(join(dir,'asset-licenses.json'),buildAssetLicenses(opts.manifest,film));
  if(opts.renderInfo)await saveJson(join(dir,'render-info.json'),opts.renderInfo);
  await saveJson(join(dir,'storyboard.json'),film);
  await saveJson(join(dir,'metadata.json'),{title:s.title,titleOptions,description:s.premise,summary:meta.summary,genre:s.genre,
    language:s.language,seconds:film.frames/fps,hashtags:meta.hashtags,keywords:meta.keywords,
    profile:meta.profile,series:meta.seriesName?{name:meta.seriesName,episode:meta.episodeNumber}:undefined,
    profileCheck:opts.profileCheck??undefined,aiDisclosure:meta.aiDisclosure,
    rewardsNote:meta.rewardsNote,
    syntheticDisclosure:'Xem và áp dụng mục khai báo khi tải lên nếu nội dung tổng hợp hoặc chỉnh sửa thuộc trường hợp phải công bố.',
    review:'Chờ người dùng duyệt',licenses:'licenses.json'});
  await saveJson(join(dir,'licenses.json'),{
    visual:{source:'TWIST FACTORY',type:'SVG và thiết kế nhân vật nguyên bản'},
    background:film.background?{source:'Ảnh nhập từ thiết bị',license:'Người nhập xác nhận có quyền sử dụng'}:undefined,
    musicAndEffects:{source:'TWIST FACTORY',type:'Tổng hợp bằng công thức trong src/audio.ts'},
    importedAudio:(film.audioLicenses??[]).map(a=>({name:a.name,license:a.license,source:a.source})),
    voices:[...(film.voiceProvider||!imported&&s.scenes.some(scene=>scene.narration||scene.dialogue.length)?[speechNotice(film.voiceProvider)]:[]),
      ...(imported?[{name:'Audio nhập',license:'Người nhập xác nhận có quyền sử dụng'}]:[])]
  });
}
