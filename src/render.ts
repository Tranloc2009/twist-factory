
import {bundle} from '@remotion/bundler';
import {makeCancelSignal,renderMedia,selectComposition} from '@remotion/renderer';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdir,rename,rm,stat,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {availableParallelism} from 'node:os';
import {root,saveJson} from './io.ts';
import {assess,fps} from './schema.ts';
import type {Film} from './schema.ts';
import {subtitles} from './audio.ts';
import {speechNotice} from './voice.ts';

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
 * Số luồng dựng khung. Trước đây cố định là 2 dù máy có nhiều nhân.
 * Mặc định: số nhân CPU (tối thiểu 2, tối đa 8). Trên i3-1115G4 (2 nhân/4 luồng)
 * cho 4, trên i5-12400F (6 nhân/12 luồng) cho 8. Đặt TWIST_CONCURRENCY để ép
 * một giá trị khác (1–16). Đọc env mỗi lần gọi để test và đổi giữa chừng được.
 */
export function renderConcurrency():number{
  const forced=Number(process.env.TWIST_CONCURRENCY);
  if(Number.isInteger(forced))return Math.max(1,Math.min(16,forced));
  return Math.max(2,Math.min(8,availableParallelism()));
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
export async function renderEpisode(film:Film,dir:string,previewOnly:boolean,progress:(value:number)=>void,signal:AbortSignal){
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
    await renderMedia({serveUrl,composition,inputProps,browserExecutable,codec:'h264',muted:true,
      outputLocation:out,scale:previewOnly?.5:1,concurrency:renderConcurrency(),crf:previewOnly?23:19,x264Preset:'veryfast',
      jpegQuality:85,logLevel:'error',cancelSignal:cancel.cancelSignal,
      onProgress:({progress:value})=>progress(Math.max(0,Math.min(99,Math.floor(value*100))))});
    await command(ffmpeg,['-hide_banner','-loglevel','error','-y','-i',out,'-i',join(dir,'mix.wav'),'-c:v','copy','-c:a','aac','-t',String(film.frames/fps),'-b:a','128k','-ar','48000','-movflags','+faststart',join(dir,'mux.part.mp4')],signal);
    await rename(join(dir,'mux.part.mp4'),final);
    if(!previewOnly){
      // Bản xem trước 540x960 được mã hoá lại từ bản Full HD. Trước đây ép
      // threads=2; giờ dùng chung số luồng CPU để bước này không thành nút cổ chai.
      await command(ffmpeg,['-hide_banner','-loglevel','error','-y','-i',final,'-vf','scale=540:960','-c:v','libx264','-threads',String(renderConcurrency()),'-preset','veryfast','-crf','24','-c:a','copy','-movflags','+faststart',join(dir,'preview.part.mp4')],signal);
      await rename(join(dir,'preview.part.mp4'),join(dir,'preview.mp4'));
    }
    progress(100);
  } finally {
    signal.removeEventListener('abort',onAbort);
    for(const name of ['render-video.mp4','mux.part.mp4','preview.part.mp4'])await rm(join(dir,name),{force:true}).catch(()=>{});
  }
  return final;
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
  for(let i=0;i<frames;i++){
    const offset=i*slice;let lit=0,difference=0;
    for(let j=0;j<slice;j++){
      const value=actual.out[offset+j];
      if(value>25)lit++;
      if(i>0)difference+=Math.abs(value-actual.out[offset-slice+j]);
    }
    if(lit/slice<.03)black++;
    if(difference/slice>.45)motion++;
  }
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
    fps:video?.avg_frame_rate==='30/1',duration:Math.abs(duration-film.frames/fps)<.12,
    aac:sound?.codec_name==='aac',audioMeasured:!expectsSpeech||audio.spokenClips>0,
    peak:audio.peakDb<-.5&&encodedPeakDb<-.15,voiceSignal:!expectsSpeech||encodedActive>2205,subtitles:targets&&(!expectsSpeech||cueCount>0),decodedFrames:frames>0&&!actual.err.trim(),
    noUnintendedBlack:black===0,motionPresent:motion>Math.max(1,frames*.10)};
  return {pass:Object.values(checks).every(Boolean),checks,width:video?.width,height:video?.height,duration,
    fps:video?.avg_frame_rate,durationExpected:film.frames/fps,peakDbPreEncode:audio.peakDb,
    encodedPeakDb,spokenClips:audio.spokenClips,cueCount,samples:frames,blackSamples:black,movingSamples:motion,
    artistic:assess(film.story)};
}
export async function contactFrames(file:string,film:Film,dir:string,signal:AbortSignal){
  const path=join(dir,'frames');await mkdir(path,{recursive:true});
  const extract=async(at:number,out:string)=>command(ffmpeg,['-hide_banner','-loglevel','error','-y','-ss',String(at),'-i',file,
    '-frames:v','1','-vf','scale=540:960','-threads','1',out],signal);
  // Trước đây trích từng khung nối tiếp nhau (6 cảnh = 6 lần gọi ffmpeg).
  // Các khung độc lập nhau nên trích song song, giới hạn 4 cùng lúc để
  // không tranh CPU với bước dựng.
  const jobs=film.shots.map(shot=>{
    const first=shot.cues[0];
    const frame=first?first.start+Math.floor((first.end-first.start)/2):shot.start+Math.floor(shot.frames*.45);
    return {at:frame/fps,out:join(path,shot.id+'.png')};
  });
  await mapPool(jobs,Math.min(4,renderConcurrency()),job=>extract(job.at,job.out));
  await extract((film.shots[0].start+Math.round(film.shots[0].frames*.47))/fps,join(dir,'thumbnail.png'));
}

export async function savePackage(film:Film,dir:string,imported:boolean){
  const s=film.story;
  const titleOptions=[s.title,...s.alternateTitles];
  for(const fallback of [s.language==='vi'?s.title+' · Phim hoạt hình ngắn':s.title+' · An animated short',
    s.language==='vi'?s.title+' · Chuyện trong một phút':s.title+' · A story in one minute']){
    if(titleOptions.length<3&&!titleOptions.includes(fallback))titleOptions.push(fallback);
  }
  await writeFile(join(dir,'subtitles.srt'),subtitles(film),'utf8');
  await writeFile(join(dir,'script.txt'),[s.title,s.premise,...s.scenes.map((item,i)=>[String(i+1)+' · '+item.id,item.visual,item.narration,...item.dialogue.map(line=>line.speaker+' — '+line.text)].filter(Boolean).join('\n'))].join('\n\n'),'utf8');
  await saveJson(join(dir,'storyboard.json'),film);
  await saveJson(join(dir,'metadata.json'),{title:s.title,titleOptions,description:s.premise,summary:s.premise,genre:s.genre,
    language:s.language,seconds:film.frames/fps,hashtags:s.language==='vi'?['#PhimHoatHinh','#TruyenNgan','#Shorts']:['#AnimatedShort','#ShortStory','#Shorts'],
    syntheticDisclosure:'Xem và áp dụng mục khai báo khi tải lên nếu nội dung tổng hợp hoặc chỉnh sửa thuộc trường hợp phải công bố.',
    review:'Chờ người dùng duyệt',licenses:'licenses.json'});
  await saveJson(join(dir,'licenses.json'),{
    visual:{source:'TWIST FACTORY',type:'SVG và thiết kế nhân vật nguyên bản'},
    background:film.background?{source:'Ảnh nhập từ thiết bị',license:'Người nhập xác nhận có quyền sử dụng'}:undefined,
    musicAndEffects:{source:'TWIST FACTORY',type:'Tổng hợp bằng công thức trong src/audio.ts'},
    voices:[...(film.voiceProvider||!imported&&s.scenes.some(scene=>scene.narration||scene.dialogue.length)?[speechNotice(film.voiceProvider)]:[]),
      ...(imported?[{name:'Audio nhập',license:'Người nhập xác nhận có quyền sử dụng'}]:[])]
  });
}
