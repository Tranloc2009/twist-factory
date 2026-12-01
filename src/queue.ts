
import {randomUUID} from 'node:crypto';
import {access,cp,mkdir,readFile,readdir,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {prepareAudio} from './audio.ts';
import {dataDir,defaultOutput,loadJson,saveJson} from './io.ts';
import {station,tomorrow,tomorrowDirected} from './examples.ts';
import {buildCover,contactFrames,crfForQuality,rendererStatus,renderEpisode,renderEpisodeIncremental,savePackage,verifyMedia} from './render.ts';
import {runQualityControl} from './quality.ts';
import {audioInputHash,coverHash,fileSha256,planRender} from './incremental.ts';
import type {RenderPlan,RenderSettings} from './incremental.ts';
import {checkTikTokProfile,pickCoverFrameSeconds} from './export.ts';
import type {ProfileCheck} from './export.ts';
import {assetDataUri,getAsset,libraryDir,listAssets,readAssetFile} from './library.ts';
import {importStory,requestSchema} from './story.ts';
import type {Request} from './story.ts';
import {assess,validateStory} from './schema.ts';
import type {Story} from './schema.ts';
import {getProvider} from './voice.ts';
import {backgroundsDir,readBackground} from './background.ts';
import {characterVoiceMap,listCharacters} from './characters.ts';
import {resolveSceneVisuals} from './visuals.ts';
import {storyHash,validateManifest,renderProfileSeconds} from './manifest.ts';
import type {ProductionManifest} from './manifest.ts';
import {subtitleSafeZoneWarnings} from './subtitles.ts';
import type {ImportedAudio} from './audio.ts';
import {applyContinuity, facingWarnings} from './cinematics.ts';
import type {ContinuityPlan} from './cinematics.ts';
import {directStory} from './director.ts';
import {applyPacing,PACING_PARAMS,pacingWarnings} from './pacing.ts';
import type {PacingParams,PacingPlan} from './pacing.ts';
import type {FilmVisuals} from './schema.ts';

/** Đọc production project đã lưu (Phase B): story + manifest, kiểm tra hash khớp. */
export async function loadProject(id:string):Promise<{story:Story;manifest:ProductionManifest}>{
  if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Mã project không hợp lệ.');
  const dir=join(dataDir,'projects',id);
  const story=validateStory(await loadJson<unknown>(join(dir,'story.json')));
  const manifest=validateManifest(await loadJson<unknown>(join(dir,'production-manifest.json')));
  if(manifest.storyHash!==storyHash(story))throw Error('Manifest của project không khớp với kịch bản đã lưu. Hãy lưu lại project từ trình nhập kịch bản.');
  return {story,manifest};
}

/** Kế thừa vị trí + hướng mặt nhân vật từ cảnh trước (Phase D).
 *  Chỉ áp khi manifest của project bật inherit ở cảnh đó và không đổi bối cảnh;
 *  override tay luôn thắng. Trả story mới + cảnh báo để ghi vào nhật ký job. */
export function applyProjectContinuity(story:Story,manifest:ProductionManifest):{story:Story;warnings:string[]}{
  const plan:ContinuityPlan=Object.fromEntries(manifest.scenes.map(s=>[s.sceneId,{inherit:s.continuity.inherit,overrides:s.continuity.overrides}]));
  const continued=applyContinuity(story,plan);
  const warnings=[...continued.warnings,...facingWarnings(continued.scenes)];
  return {story:{...story,scenes:continued.scenes},warnings};
}

/** Cấu hình âm thanh + phụ đề của project (Phase F): giọng riêng từng nhân
 *  vật, nhạc/SFX import, preset phụ đề, font. Trả về options cho prepareAudio
 *  và thông tin font/giấy phép để gắn vào Film. */
export async function projectAudioOptions(manifest:ProductionManifest):Promise<{
  options:Parameters<typeof prepareAudio>[6]; fontUrl?:string; fontFamily?:string;
  audioLicenses:{name:string;license:string;source:string}[]; warnings:string[]}>{
  const warnings:string[]=[];
  const characters=await listCharacters();
  const options:NonNullable<Parameters<typeof prepareAudio>[6]>={};
  options.characterVoices=characterVoiceMap(characters);
  options.audioConfig=manifest.audio;
  options.subtitleEdits=manifest.subtitles.edits;
  const audioLicenses:{name:string;license:string;source:string}[]=[];
  const studioUrl='http://127.0.0.1:'+(process.env.TWIST_PORT??'4177');
  let fontUrl:string|undefined, fontFamily:string|undefined;
  // Nhạc nền import (WAV/MP3/M4A/OGG — giải mã trong prepareAudio).
  if(manifest.audio.musicAssetId){
    try{
      const {asset,buffer}=await readAssetFile(manifest.audio.musicAssetId);
      if(asset.category!=='music')warnings.push(`Nhạc nền “${asset.name}” thuộc danh mục “${asset.category}”, không phải nhạc — đã dùng nhạc tổng hợp.`);
      else{
        options.musicAsset={name:asset.name,buffer,fileType:asset.fileType,license:asset.license,source:'Thư viện tài nguyên'};
        audioLicenses.push({name:asset.name,license:asset.license||'Chưa rõ giấy phép',source:'Thư viện tài nguyên'});
      }
    }catch(error){warnings.push(`Nhạc nền (mã ${manifest.audio.musicAssetId}) không đọc được — đã dùng nhạc tổng hợp. ${error instanceof Error?error.message:''}`);}
  }
  // SFX import gán theo cảnh.
  const sfxIds=[...new Set(manifest.scenes.flatMap(s=>s.sfxAssets))];
  if(sfxIds.length){
    const sfxAssets=new Map<string,ImportedAudio>();
    const sceneSfx:Record<string,string[]>={};
    for(const scene of manifest.scenes){
      sceneSfx[scene.sceneId]=scene.sfxAssets;
      for(const id of scene.sfxAssets){
        if(sfxAssets.has(id))continue;
        try{
          const {asset,buffer}=await readAssetFile(id);
          if(asset.category!=='sfx')warnings.push(`Asset “${asset.name}” ở cảnh ${scene.sceneId} thuộc danh mục “${asset.category}”, không phải hiệu ứng — đã bỏ qua.`);
          else{
            sfxAssets.set(id,{name:asset.name,buffer,fileType:asset.fileType,license:asset.license,source:'Thư viện tài nguyên'});
            audioLicenses.push({name:asset.name,license:asset.license||'Chưa rõ giấy phép',source:'Thư viện tài nguyên'});
          }
        }catch(error){warnings.push(`SFX ở cảnh ${scene.sceneId} (mã ${id}) không đọc được — đã bỏ qua. ${error instanceof Error?error.message:''}`);}
      }
    }
    options.sfxAssets=sfxAssets;
    options.sceneSfx=sceneSfx;
  }
  // Font phụ đề từ Thư viện: render tải qua URL studio (cần Studio đang chạy khi dựng).
  if(manifest.subtitles.fontAssetId){
    try{
      const {asset}=await readAssetFile(manifest.subtitles.fontAssetId);
      if(asset.category!=='font')warnings.push(`Font “${asset.name}” thuộc danh mục “${asset.category}”, không phải font — đã dùng Arial.`);
      else{fontUrl=studioUrl+'/api/library/file/'+asset.id; fontFamily='TwistCustomFont';}
    }catch(error){warnings.push(`Font phụ đề (mã ${manifest.subtitles.fontAssetId}) không đọc được — đã dùng Arial. ${error instanceof Error?error.message:''}`);}
  }
  return {options,fontUrl,fontFamily,audioLicenses,warnings};
}

/** Phân giải gán asset trong manifest thành visual từng cảnh để đưa vào Film. */
export async function projectVisuals(manifest:ProductionManifest,story?:Story):Promise<{visuals:FilmVisuals;warnings:string[]}>{
  const assets=await listAssets();
  const characters=await listCharacters();
  return resolveSceneVisuals(manifest,{
    assets:new Map(assets.map(a=>[a.id,a])),
    assetsByName:new Map(assets.map(a=>[a.name.toLowerCase(),a])),
    characters:new Map(characters.map(c=>[c.id,c])),
    dataUriFor:(asset)=>assetDataUri(asset.id),
    studioUrl:'http://127.0.0.1:'+(process.env.TWIST_PORT??'4177'),
  },story);
}

/**
 * Hash đầu vào của bản trộn audio (Phase H): giọng, volume từng track, nhạc,
 * SFX, phụ đề sửa tay, audio import, profile pacing. Đổi bất kỳ thứ nào thì
 * trộn lại; không đổi thì dùng lại mix.wav trong checkpoint.
 */
export async function audioInputHashFor(story:Story,manifest:ProductionManifest|undefined,audioImports:Record<string,string>,pacingProfile?:string):Promise<string>{
  const sfxAssets:{id:string;sha256:string}[]=[];
  let musicAsset:{id:string;sha256:string}|null=null;
  if(manifest){
    const byId=new Map(manifest.assets.map(a=>[a.id,a]));
    if(manifest.audio.musicAssetId){
      const asset=byId.get(manifest.audio.musicAssetId);
      if(asset)musicAsset={id:asset.id,sha256:asset.sha256};
    }
    for(const id of new Set(manifest.scenes.flatMap(s=>s.sfxAssets))){
      const asset=byId.get(id);
      if(asset)sfxAssets.push({id:asset.id,sha256:asset.sha256});
    }
  }
  const importHashes:{sceneId:string;sha256:string}[]=[];
  for(const [sceneId,assetId] of Object.entries(audioImports)){
    const file=join(importsDir,assetId+'.wav');
    try{
      importHashes.push({sceneId,sha256:await fileSha256(file)});
    }catch{
      throw Error(`Không tìm thấy audio import của cảnh ${sceneId} để kiểm tra hash đầu vào.`);
    }
  }
  const characters=manifest?await listCharacters():[];
  return audioInputHash({
    story,voiceProvider:getProvider(story.language).id,
    characterVoices:manifest?[...characterVoiceMap(characters).entries()]:undefined,
    audioConfig:manifest?.audio,subtitleEdits:manifest?.subtitles.edits,
    musicAsset,sfxAssets,audioImports:importHashes,pacingProfile,
  });
}

export type Status='queued'|'writing'|'validating'|'storyboarding'|'audio'|'compiling'|'rendering'|'quality'|'completed'|'failed'|'paused'|'canceled'|'skipped';
const running=new Set<Status>(['writing','validating','storyboarding','audio','compiling','rendering','quality']);
type Job={id:string;episodeId:string;dir:string;created:string;completed?:string;status:Status;stage:Status;
  title?:string;genre?:string;language?:Story['language'];duration?:number;approved?:boolean;
  progress?:number;error?:string;logs:{time:string;text:string}[];
  request:Request;overrideVoice?:boolean;revisionOf?:string};
type Settings={language:'vi'|'en';outputDir:string;onboarded:boolean};
type State={paused:boolean;next:number;settings:Settings;jobs:Job[]};
const stateFile=join(dataDir,'state.json');
const initial:State={paused:false,next:3,settings:{language:'vi',outputDir:defaultOutput,onboarded:false},jobs:[]};
const state=await loadJson(stateFile,initial);
for(const job of state.jobs) if(running.has(job.status)){
  job.status='queued'; job.progress=undefined; append(job,'Tiếp tục từ checkpoint sau khi mở lại studio.');
}
const now=()=>new Date().toISOString();
function append(job:Job,text:string){
  job.logs.push({time:new Date().toISOString(),text});
  job.logs=job.logs.slice(-45);
}
let pending=Promise.resolve();
function persist(){
  const snapshot=structuredClone(state);
  const saving=pending.catch(()=>{}).then(()=>saveJson(stateFile,snapshot));
  pending=saving;
  return saving;
}
await persist();
let working=false;
let active:Job|undefined;
let controller:AbortController|undefined;
let closing=false;
let maintenance=false;
const checkpoint=(job:Job)=>join(dataDir,'checkpoints',job.id);
export const importsDir=join(dataDir,'audio-imports');
export const findJob=(id:string)=>state.jobs.find(job=>job.id===id);
export const queueView=()=>({...state,jobs:state.jobs.map(job=>({...job,request:{...job.request,script:undefined,audioImports:undefined}}))});

export async function health(){
  return {renderer:rendererStatus(),voice:{vi:getProvider('vi').id.split(':')[0],en:getProvider('en').id.split(':')[0]}};
}
export async function changeSettings(update:Partial<Settings>){
  if(update.outputDir){
    if(!/^[a-zA-Z]:[\\/]/.test(update.outputDir))throw Error('Nhập đường dẫn đầy đủ đến một thư mục trên máy.');
    update.outputDir=resolve(update.outputDir);
    if(update.outputDir.toLowerCase()===resolve(dataDir).toLowerCase()||update.outputDir.toLowerCase().startsWith(resolve(dataDir).toLowerCase()+'\\'))
      throw Error('Chọn thư mục lưu phim bên ngoài thư mục dữ liệu Studio.');
    await mkdir(update.outputDir,{recursive:true});
  }
  Object.assign(state.settings,update);
  await persist();
}
function sampleStory(source:Request['source']){
  if(source==='station')return station;
  return getProvider('vi').id.startsWith('piper:')?tomorrowDirected:tomorrow;
}

export async function enqueue(request:Request,options:{overrideVoice?:boolean;revisionOf?:string}={}){
  if(!rendererStatus().ready)throw Error('Bộ dựng chưa sẵn sàng. Kiểm tra Chrome hoặc Edge và chạy lại Setup.');
  let story:Story|undefined;
  if(request.projectId){
    // Sản xuất từ production project đã lưu: story + manifest gán asset đi kèm.
    story=(await loadProject(request.projectId)).story;
  }else{
    story=request.mode==='import'?importStory(request,options.overrideVoice):request.mode==='sample'?sampleStory(request.source):undefined;
  }
  if(request.background)await readBackground(request.background);
  if(story){
    for(const [scene,id] of Object.entries(request.audioImports)){
      if(!story.scenes.some(s=>s.id===scene))throw Error('Không tìm thấy mã cảnh '+scene+'.');
      await access(join(importsDir,id+'.wav')).catch(()=>{throw Error('Không tìm thấy audio đã tải của cảnh '+scene+'.');});
    }
  }else if(Object.keys(request.audioImports).length)throw Error('Âm thanh WAV chỉ dùng với phim mẫu hoặc kịch bản có mã cảnh.');
  const created=now(), jobs:Job[]=[];
  const id=randomUUID();
  const episodeId='episode-'+String(state.next++).padStart(4,'0')+'-'+id.slice(0,6);
  const job:Job={id,episodeId,dir:join(state.settings.outputDir,episodeId),created,status:state.paused?'paused':'queued',
    stage:'queued',request,title:story?.title,genre:story?.genre??request.genre,language:story?.language??request.language,logs:[],...options};
  append(job,'Thêm vào hàng đợi.');
  state.jobs.push(job);jobs.push(job);
  await persist();
  kick();
  return jobs.map(j=>j.id);
}

class QueuePause extends Error {}
async function stage(job:Job,status:Status,message:string,signal:AbortSignal){
  signal.throwIfAborted();
  if(state.paused||closing)throw new QueuePause();
  job.status=job.stage=status;
  job.progress=undefined;
  append(job,message);
  await persist();
}
async function run(job:Job,signal:AbortSignal){
  const dir=checkpoint(job);
  await mkdir(dir,{recursive:true});
  await mkdir(job.dir,{recursive:true});
  const start=performance.now();
  // Manifest của project (Phase G): đọc một lần rồi dùng chung cho đạo diễn,
  // pacing, audio, fps/quality, kiểm tra hồ sơ, gói xuất và cover — tránh
  // đọc lại file nhiều lần trong một lần chạy.
  let projectManifest:ProductionManifest|undefined;
  const loadManifest=async():Promise<ProductionManifest|undefined>=>{
    if(!projectManifest&&job.request.projectId)projectManifest=(await loadProject(job.request.projectId)).manifest;
    return projectManifest;
  };
  const storyFile=join(dir,'story.json'), audioFile=join(dir,'audio.json'), renderedFile=join(dir,'render.json');
  let story=await loadJson<Story|null>(storyFile,null);
  if(!story){
    await stage(job,'writing',job.request.mode==='sample'?'Đọc kịch bản mẫu.':'Đọc kịch bản đã nhập.',signal);
    if(job.request.projectId)story=(await loadProject(job.request.projectId)).story;
    else if(job.request.mode==='sample')story=sampleStory(job.request.source);
    else if(job.request.mode==='import')story=importStory(job.request,job.overrideVoice);
    else throw Error('Chế độ tự động viết kịch bản đã bị gỡ. Hãy nhập kịch bản bằng tay hoặc dùng phim mẫu.');
    await stage(job,'validating','Kiểm tra dữ liệu cảnh và manh mối.',signal);
    story=validateStory(story,job.request.mode!=='import');
    if(job.request.projectId){
      // Continuity (Phase D): cảnh sau kế thừa vị trí + hướng mặt từ cảnh
      // trước khi manifest bật inherit và không đổi bối cảnh; override tay thắng.
      const manifest=(await loadManifest())!;
      // Phase F: giọng kể + preset phụ đề trong manifest thắng story gốc
      // (mặc định trong manifest đã bằng story nên manifest cũ không đổi gì).
      story={...story,voice:manifest.render.voice,subtitleStyle:manifest.subtitles.preset};
      const continued=applyProjectContinuity(story,manifest);
      story=continued.story;
      for(const warning of continued.warnings.slice(0,8))append(job,'Liên tục: '+warning);
      if(continued.warnings.length>8)append(job,'Liên tục: còn '+(continued.warnings.length-8)+' cảnh báo khác.');
    }
    await saveJson(storyFile,story);
  }
  job.title=story.title;
  job.language=story.language;
  job.genre=story.genre;
  // Đạo diễn + pacing (Phase E) chỉ áp cho project đã lưu — phim mẫu và
  // import tay giữ hành vi cũ. Plan được giữ lại để so với WAV thật sau audio.
  let pacingPlan:PacingPlan|undefined, pacingParams:PacingParams|undefined;
  if(job.request.projectId){
    const manifest=(await loadManifest())!;
    const directed=directStory(story,Object.fromEntries(manifest.scenes.map(s=>[s.sceneId,s.camera??{}])));
    story=directed.story;
    for(const warning of directed.warnings.slice(0,8))append(job,'Đạo diễn: '+warning);
    if(directed.warnings.length>8)append(job,'Đạo diễn: còn '+(directed.warnings.length-8)+' cảnh báo khác.');
    pacingParams=PACING_PARAMS[manifest.pacing?.profile??'fast-mystery'];
    const paced=applyPacing(story,pacingParams.id,{targetMaxSec:renderProfileSeconds[manifest.render.profile].max,
      targetMinSec:renderProfileSeconds[manifest.render.profile].min,sceneSeconds:manifest.pacing?.sceneSeconds});
    story=paced.story; pacingPlan=paced.plan;
    for(const warning of paced.plan.warnings.slice(0,8))append(job,'Nhịp phim: '+warning);
  }
  let audio=await loadJson<Awaited<ReturnType<typeof prepareAudio>>|null>(audioFile,null);
  if(audio&&!await access(join(dir,'mix.wav')).then(()=>true,()=>false))audio=null;
  // Hash đầu vào audio (Phase H): checkpoint audio chỉ dùng lại khi giọng,
  // volume, nhạc, SFX, phụ đề sửa tay và audio import đều không đổi.
  // Checkpoint cũ (trước Phase H) không có inputHash nên trộn lại một lần.
  const audioImportsMap=Object.fromEntries(Object.entries(job.request.audioImports).map(([scene,id])=>[scene,join(importsDir,id+'.wav')]));
  const audioHash=await audioInputHashFor(story,projectManifest,audioImportsMap,pacingParams?.id);
  const savedAudioHash=(audio as {inputHash?:string}|null)?.inputHash;
  if(audio&&savedAudioHash!==audioHash){
    audio=null;
    append(job,savedAudioHash?'Âm thanh: đầu vào đổi (giọng/nhạc/SFX/phụ đề/volume) — trộn lại, dùng lại WAV từng câu trong cache.':'Âm thanh: checkpoint cũ chưa có hash đầu vào — trộn lại một lần để ghi hash.');
  }
  // Cảnh báo asset thiếu/lệch danh mục (Phase C) — giữ lại để đưa vào báo cáo
  // QC (Phase H). Khi dùng lại checkpoint audio thì đọc từ file đã lưu.
  let assetWarnings: string[] = (audio as {assetWarnings?: string[]}|null)?.assetWarnings ?? [];
  if(!audio){
    await stage(job,'storyboarding','Lập danh sách cảnh, nhân vật và góc máy.',signal);
    await saveJson(join(dir,'scene-plan.json'),{scenes:story.scenes,review:assess(story)});
    await stage(job,'audio','Tạo hoặc đọc WAV, dựng nhạc và hiệu ứng.',signal);
    const audioImports=audioImportsMap;
    // Âm thanh Phase F (chỉ cho project đã lưu): giọng riêng từng nhân vật,
    // nhạc/SFX import, volume từng track, ducking, sửa tay phụ đề.
    let audioOptions:Parameters<typeof prepareAudio>[6];
    let projectFont:{url?:string;family?:string}={};
    let projectLicenses:{name:string;license:string;source:string}[]=[];
    let projectAudioWarnings:string[]=[];
    if(job.request.projectId){
      const manifest=(await loadManifest())!;
      const resolved=await projectAudioOptions(manifest);
      audioOptions=resolved.options;
      projectFont={url:resolved.fontUrl,family:resolved.fontFamily};
      projectLicenses=resolved.audioLicenses;
      projectAudioWarnings=resolved.warnings;
    }
    audio=await prepareAudio(story,dir,join(dataDir,'audio-cache'),audioImports,()=>signal.throwIfAborted(),pacingParams,audioOptions);
    if(job.request.background)audio.film.background=await readBackground(job.request.background);
    if(job.request.projectId){
      // Nối asset thật theo manifest: nền per-scene + nhân vật PNG/layered/sprite/video.
      const manifest=(await loadManifest())!;
      const resolved=await projectVisuals(manifest,story);
      audio.film.visuals=resolved.visuals;
      assetWarnings=resolved.warnings;
      for(const warning of resolved.warnings.slice(0,8))append(job,'Asset: '+warning);
      if(resolved.warnings.length>8)append(job,'Asset: còn '+(resolved.warnings.length-8)+' cảnh báo khác.');
      // Font phụ đề + giấy phép nhạc/SFX import (Phase F).
      if(projectFont.url){audio.film.subtitleFontUrl=projectFont.url;audio.film.subtitleFontFamily=projectFont.family;}
      audio.film.subtitlePosition=manifest.subtitles.position;
      if(projectLicenses.length)audio.film.audioLicenses=projectLicenses;
      const mixWarnings=[...projectAudioWarnings,...audio.warnings];
      for(const warning of mixWarnings.slice(0,8))append(job,'Âm thanh: '+warning);
      if(mixWarnings.length>8)append(job,'Âm thanh: còn '+(mixWarnings.length-8)+' cảnh báo khác.');
      append(job,`Âm thanh: đỉnh ${audio.report.peakDb.toFixed(1)} dB, RMS ${audio.report.rmsDb.toFixed(1)} dB, im lặng ${audio.report.silenceSec.toFixed(1)}s.`);
      // Safe-zone phụ đề (Phase F): hộp phụ đề có rơi vào vùng UI TikTok không.
      const subWarnings=audio.film.shots.flatMap(shot=>{
        const lines=Math.max(1,...shot.cues.map(c=>c.text.split('\n').length));
        return subtitleSafeZoneWarnings(lines,manifest.subtitles.position,shot.id);
      });
      for(const warning of subWarnings.slice(0,8))append(job,'Phụ đề: '+warning);
    }
    // FPS xuất (Phase G): lấy từ manifest, mặc định 30 cho phim mẫu/import tay.
    if(projectManifest)audio.film.fps=projectManifest.render.fps;
    await saveJson(audioFile,{...audio,inputHash:audioHash,assetWarnings});
  }
  // So thời lượng lời thoại thật (WAV) với kế hoạch pacing — lời dài hơn
  // kế hoạch thì cảnh đã kéo dài theo WAV, báo rõ để kiểm tra lại nhịp phim.
  if(pacingPlan){
    const spokenWarnings=pacingWarnings(audio.film,pacingPlan);
    for(const warning of spokenWarnings.slice(0,8))append(job,'Nhịp phim: '+warning);
    if(spokenWarnings.length>8)append(job,'Nhịp phim: còn '+(spokenWarnings.length-8)+' cảnh báo khác.');
  }
  job.duration=audio.film.frames/30;
  // Kiểm tra hồ sơ TikTok (Phase G) bằng thời lượng thật: chỉ cảnh báo,
  // không tự sửa kịch bản hay thêm/bớt cảnh.
  let profileCheck:ProfileCheck|undefined;
  if(projectManifest){
    profileCheck=checkTikTokProfile(story,job.duration,projectManifest.render.profile,{seriesName:projectManifest.series.name});
    for(const warning of profileCheck.warnings.slice(0,8))append(job,'Hồ sơ TikTok: '+warning);
    if(profileCheck.warnings.length>8)append(job,'Hồ sơ TikTok: còn '+(profileCheck.warnings.length-8)+' cảnh báo khác.');
  }
  // Render tăng dần (Phase H): lập kế hoạch theo hash nội dung từng cảnh.
  // Đổi 1 cảnh → chỉ dựng lại cảnh đó; không đổi gì → dùng lại video cũ.
  const renderSettings:RenderSettings={quality:projectManifest?.render.quality??'standard',
    fps:audio.film.fps??30,preview:job.request.preview,
    crf:crfForQuality(projectManifest?.render.quality??'standard',job.request.preview)};
  const prevSnapshot=await loadJson<{scenes?:Record<string,{hash:string;inputs:Record<string,unknown>}>}|null>(join(dir,'plan.json'),null);
  const plan:RenderPlan=await planRender(audio.film,renderSettings,{prevSnapshot});
  for(const line of plan.summary)append(job,line);
  let rendered=await loadJson<{name:string;seconds:number}|null>(renderedFile,null);
  if(rendered&&!await access(join(job.dir,rendered.name)).then(()=>true,()=>false))rendered=null;
  // Video chỉ dùng lại khi checkpoint render còn khớp plan (không đổi cảnh,
  // phụ đề hay cài đặt render) VÀ file còn tồn tại.
  const videoReusable=Boolean(rendered)&&plan.video==='reuse';
  if(!videoReusable){
    if(rendered)append(job,'Render: video cũ không còn khớp nội dung mới — dựng lại theo kế hoạch tăng dần.');
    rendered=null;
    await stage(job,'compiling','Chốt timeline từ thời lượng âm thanh đã đo.',signal);
    const audioName=join(job.dir,'mix.wav');
    const {copyFile,rm}=await import('node:fs/promises');
    await copyFile(join(dir,'mix.wav'),audioName);
    await stage(job,'rendering','Dựng và mã hóa video bằng Remotion.',signal);
    const renderStart=performance.now();
    let lastSave=0;
    const onProgress=(value:number)=>{
      job.progress=value;
      if(Date.now()-lastSave>2200){
        lastSave=Date.now();
        void persist().catch(console.error);
      }
    };
    try{
      if(plan.video==='segments'&&!job.request.preview){
        // Chỉ dựng lại cảnh chưa có trong cache; ghép lỗi thì dựng lại toàn phim.
        try{
          const inc=await renderEpisodeIncremental(audio.film,job.dir,plan,renderSettings,onProgress,signal);
          append(job,`Render tăng dần: dùng lại ${inc.result.reused} cảnh từ cache, dựng mới ${inc.result.rendered} cảnh.`);
        }catch(error){
          append(job,'Render tăng dần lỗi ('+(error instanceof Error?error.message:String(error))+') — dựng lại toàn phim.');
          await renderEpisode(audio.film,job.dir,job.request.preview,onProgress,signal,projectManifest?.render.quality??'standard');
        }
      }else{
        await renderEpisode(audio.film,job.dir,job.request.preview,onProgress,signal,projectManifest?.render.quality??'standard');
      }
    }finally{await rm(audioName,{force:true});}
    rendered={name:job.request.preview?'preview.mp4':'final.mp4',seconds:(performance.now()-renderStart)/1000};
    await saveJson(renderedFile,rendered);
  }else{
    append(job,'Render: dùng lại video đã dựng (không đổi cảnh, phụ đề hay cài đặt render).');
  }
  if(!rendered)throw Error('Không dựng được video — checkpoint render trống.');
  await saveJson(join(dir,'plan.json'),plan.snapshot);
  await stage(job,'quality','Mở video, đọc luồng hình và tiếng, trích khung đại diện.',signal);
  const file=join(job.dir,rendered.name);
  const technical=await verifyMedia(file,audio.film,audio,job.request.preview,signal);
  const totalSeconds=(performance.now()-start)/1000;
  const sheetWarning=await contactFrames(file,audio.film,job.dir,signal);
  if(sheetWarning)append(job,'Contact sheet: '+sheetWarning);
  // QC đầy đủ (Phase H): kỹ thuật + storyboard + phụ đề + hình ảnh từ
  // contact sheet. Chỉ pass khi mọi check bắt buộc đều đạt.
  const quality=await runQualityControl({file,film:audio.film,audio,technical,
    framesDir:join(job.dir,'frames'),assetWarnings,preview:job.request.preview});
  await saveJson(join(job.dir,'quality-report.json'),{...quality,renderSeconds:rendered.seconds,totalSeconds,renderPlan:{video:plan.video,reused:plan.reused,toRender:plan.toRender}});
  for(const warning of quality.warnings.slice(0,8))append(job,'QC: '+warning);
  if(quality.warnings.length>8)append(job,'QC: còn '+(quality.warnings.length-8)+' cảnh báo khác — xem quality-report.json.');
  if(!quality.pass)throw Error('Video chưa qua kiểm tra chất lượng: '+quality.mandatoryFailed.join(', '));
  // Gói xuất đầy đủ (Phase G): script.md, story.json, manifest, caption,
  // hashtag, giấy phép asset per-scene, render-info.
  const fpsOut=audio.film.fps??30;
  await savePackage(audio.film,job.dir,Boolean(Object.keys(job.request.audioImports).length),{
    manifest:projectManifest,profileCheck,
    renderInfo:{width:1080,height:1920,fps:fpsOut,codec:'h264',audioCodec:'aac',audioSampleRateHz:48000,
      pixelFormat:'yuv420p',fastStart:true,crf:crfForQuality(projectManifest?.render.quality??'standard',job.request.preview),
      x264Preset:'veryfast',quality:projectManifest?.render.quality??'standard',preview:job.request.preview,
      profile:projectManifest?.render.profile??'tiktok-discovery',targetSeconds:projectManifest?.render.targetSeconds,
      durationSec:job.duration,renderSeconds:rendered.seconds,totalSeconds},
  });
  // Cover (Phase G): khung ở giữa cảnh twist cuối (hoặc giữa phim), tiêu đề
  // theo manifest; chữ chỉ vẽ được khi có ffmpeg đầy đủ (drawtext).
  // Đổi tiêu đề cover → chỉ làm lại cover (Phase H): hash cover gồm cả
  // videoHash nên video đổi thì cover cũng làm lại theo khung mới.
  const coverFrame=projectManifest?.cover.frameSeconds??pickCoverFrameSeconds(audio.film);
  const coverInputHash=coverHash({title:projectManifest?.cover.title||story.title,
    color:projectManifest?.cover.color??'#FFFFFF',position:projectManifest?.cover.position??'bottom',
    frameSeconds:coverFrame,fontAssetId:projectManifest?.cover.fontAssetId??'',videoHash:plan.videoHash});
  const prevCoverHash=(prevSnapshot as {coverHash?:string}|null)?.coverHash;
  const coverExists=await access(join(job.dir,'cover.png')).then(()=>true,()=>false);
  if(coverExists&&prevCoverHash===coverInputHash){
    append(job,'Cover: dùng lại cover.png (không đổi tiêu đề hay video).');
  }else{
    let coverFontFile:string|undefined;
    if(projectManifest?.cover.fontAssetId){
      try{const asset=await getAsset(projectManifest.cover.fontAssetId);coverFontFile=join(libraryDir,asset.fileName);}
      catch{/* font thiếu thì dùng font mặc định của máy */}
    }
    const cover=await buildCover({videoFile:file,outFile:join(job.dir,'cover.png'),frameSeconds:coverFrame,
      title:projectManifest?.cover.title||story.title,fontFile:coverFontFile,
      color:projectManifest?.cover.color,position:projectManifest?.cover.position,signal});
    append(job,cover.withTitle?'Đã tạo cover.png (có tiêu đề).':'Đã tạo cover.png (chỉ có ảnh khung).');
    if(cover.warning)append(job,'Cover: '+cover.warning);
  }
  await saveJson(join(dir,'plan.json'),{...plan.snapshot,coverHash:coverInputHash});
  signal.throwIfAborted();
  job.completed=now();job.stage=job.status='completed';job.progress=100;
  append(job,'Đã kiểm tra kỹ thuật. Chờ bạn xem và duyệt phim.');
}
function kick(){
  if(working||state.paused||closing||maintenance)return;
  working=true;
  void (async()=>{
    try{
      while(!state.paused&&!closing){
        const job=state.jobs.find(j=>j.status==='queued'||j.status==='paused');
        if(!job)break;
        active=job; controller=new AbortController();
        try {await run(job,controller.signal);}
        catch(error){
          if(closing||error instanceof QueuePause){job.status=closing?'queued':'paused';job.progress=undefined;append(job,'Đã giữ các công đoạn có checkpoint.');}
          else if(controller.signal.aborted){job.status='canceled';job.progress=undefined;append(job,'Đã hủy tác vụ.');}
          else {job.status='failed';job.error=error instanceof Error?error.message:String(error);append(job,job.error);}
        }finally{active=undefined; controller=undefined; await persist();}
      }
    }catch(error){console.error(error);}
    finally{working=false;}
  })();
}
export const resumeStartup=kick;
export async function setPause(paused:boolean){
  state.paused=paused;
  for(const job of state.jobs){
    if(paused&&job.status==='queued'&&job!==active)job.status='paused';
    else if(!paused&&job.status==='paused')job.status='queued';
  }
  await persist();
  if(!paused)kick();
}
export async function actionJob(id:string,action:'cancel'|'retry'|'skip'|'approve'){
  const job=findJob(id);
  if(!job)throw Error('Không tìm thấy tập phim.');
  if(action==='approve'&&job.status==='completed'){
    const meta=join(job.dir,'metadata.json');
    const current=await loadJson<Record<string,unknown>>(meta);
    await saveJson(meta,{...current,review:'Đã duyệt',approvedAt:now()});
    job.approved=true;append(job,'Người dùng đã duyệt phim.');
  }else if(action==='cancel'&&job===active){controller?.abort();}
  else if(action==='cancel'&&(job.status==='queued'||job.status==='paused')){job.status='canceled';append(job,'Đã hủy tác vụ.');}
  else if(action==='skip'&&job.status==='failed'){job.status='skipped';append(job,'Đã bỏ qua lỗi của tập này.');}
  else if(action==='retry'&&['failed','skipped','canceled'].includes(job.status)){
    job.status=state.paused?'paused':'queued'; job.error=undefined;job.progress=undefined;
    if(job.stage==='quality'&&job.logs.at(-1)?.text.includes('chưa qua kiểm tra')){
      const {rm}=await import('node:fs/promises');
      await rm(join(checkpoint(job),'render.json'),{force:true});
    }
    append(job,'Thử lại từ checkpoint gần nhất.');
  }else throw Error('Tác vụ không phù hợp với trạng thái phim.');
  await persist();
  kick();
}
export async function revise(id:string,changes:{script?:string;voice?:Story['voice'];preview?:boolean}){
  const job=findJob(id);
  const dir=job?.dir??(/^episode-000[12]$/.test(id)?join(defaultOutput,id):undefined);
  if(!dir)throw Error('Không tìm thấy bản gốc.');
  const board=await loadJson<{story:Story}>(join(dir,'storyboard.json'));
  const story=changes.script??JSON.stringify({...board.story,voice:changes.voice??board.story.voice});
  return enqueue({...initialRequest,mode:'import',script:story,preview:changes.preview??false,
    voice:changes.voice??board.story.voice,subtitleStyle:board.story.subtitleStyle,audioImports:job?.request.audioImports??{},background:job?.request.background},
    {revisionOf:id,overrideVoice:Boolean(changes.voice)});
}
const initialRequest:Request={mode:'import',script:'',genre:'Mystery',style:'cinematic',language:'vi',seconds:45,voice:'narrator',subtitleStyle:'cinematic',preview:false,source:'tomorrow',audioImports:{}};
export const packaged=async()=>{
  const results=[];
  for(const [id,story] of [['episode-0001',tomorrow],['episode-0002',station]] as const){
    const dir=join(defaultOutput,id);
    const preview=id.endsWith('2');
    const quality=await loadJson<{pass:boolean;duration:number}|null>(join(dir,'quality-report.json'),null);
    if(quality?.pass && await stat(join(dir,preview?'preview.mp4':'final.mp4')).then(()=>true,()=>false))
      results.push({id,title:story.title,genre:story.genre,language:story.language,duration:quality.duration,request:{preview},status:'completed',sample:true});
  }
  return results;
};
export async function closeQueue(){
  closing=true;controller?.abort();
  const until=Date.now()+8000;
  while(working&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,125));
  await pending;
}
export async function readCheckpoint(id:string){
  const job=findJob(id);
  if(!job)return;
  return readFile(join(checkpoint(job),'story.json'),'utf8');
}

const backupsDir=join(dataDir,'backups');
export const backupList=async()=>{
  const entries=await readdir(backupsDir,{withFileTypes:true}).catch(()=>[]);
  const result:{id:string;created:string;count:number}[]=[];
  for(const entry of entries){
    if(!entry.isDirectory()||!/^[a-f0-9-]{36}$/.test(entry.name))continue;
    const snapshot=await loadJson<{created:string;jobs:Job[]}|null>(join(backupsDir,entry.name,'snapshot.json'),null).catch(()=>null);
    if(snapshot&&Array.isArray(snapshot.jobs))result.push({id:entry.name,created:snapshot.created,count:snapshot.jobs.length});
  }
  return result.sort((a,b)=>b.created.localeCompare(a.created));
};
async function copyPresent(src:string,dst:string,force=false){
  if(!await access(src).then(()=>true,()=>false))return;
  await mkdir(join(dst,'..'),{recursive:true});
  await cp(src,dst,{recursive:true,force,errorOnExist:false});
}
async function whileIdle<T>(task:()=>Promise<T>){
  if(working||maintenance||closing)throw Error('Chờ công đoạn hiện tại kết thúc rồi thử lại.');
  maintenance=true;
  try{return await task();}finally{maintenance=false;kick();}
}
export const createBackup=()=>whileIdle(async()=>{
  const project=structuredClone(state);
  const id=randomUUID(),dir=join(backupsDir,id);
  await mkdir(dir,{recursive:true});
  await copyPresent(importsDir,join(dir,'audio-imports'));
  await copyPresent(backgroundsDir,join(dir,'backgrounds'));
  for(const job of project.jobs){
    await copyPresent(job.dir,join(dir,'episodes',job.episodeId));
    await copyPresent(checkpoint(job),join(dir,'checkpoints',job.id));
  }
  await saveJson(join(dir,'snapshot.json'),{created:now(),jobs:project.jobs});
  return {id,dir};
});
export const restoreBackup=(id:string)=>whileIdle(async()=>{
  if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Mã sao lưu không hợp lệ.');
  const dir=join(backupsDir,id);
  const snapshot=await loadJson<{jobs:Job[]}>(join(dir,'snapshot.json'));
  if(!Array.isArray(snapshot.jobs))throw Error('Tệp sao lưu không hợp lệ.');
  const jobs:Job[]=[];
  for(const value of snapshot.jobs){
    const job=structuredClone(value);
    if(!/^[a-f0-9-]{36}$/.test(job.id)||!/^episode-\d{4,}-[a-f0-9]{6}$/.test(job.episodeId))throw Error('Mã tập trong bản sao lưu không hợp lệ.');
    if(state.jobs.some(j=>j.id===job.id)||jobs.some(j=>j.id===job.id))continue;
    job.request=requestSchema.parse(job.request);
    job.logs=Array.isArray(job.logs)?job.logs.slice(-45):[];
    job.dir=join(state.settings.outputDir,job.episodeId);
    job.status=running.has(job.status)||job.status==='queued'?'paused':job.status;
    append(job,'Đã khôi phục từ bản sao lưu.');
    jobs.push(job);
  }
  if(!jobs.length)return {count:0};
  await copyPresent(join(dir,'audio-imports'),importsDir);
  await copyPresent(join(dir,'backgrounds'),backgroundsDir);
  for(const job of jobs){
    const dirExists=await access(job.dir).then(()=>true,()=>false);
    if(dirExists){
      const rev=randomUUID().slice(0,6);
      job.dir=join(state.settings.outputDir,job.episodeId+'-restore-'+rev);
    }
    await copyPresent(join(dir,'episodes',job.episodeId),job.dir);
    await copyPresent(join(dir,'checkpoints',job.id),checkpoint(job));
  }
  state.jobs.push(...jobs);
  state.next=Math.max(state.next,...jobs.map(job=>Number(job.episodeId.split('-')[1])+1));
  if(jobs.some(job=>job.status==='paused'))state.paused=true;
  await persist();
  return {count:jobs.length};
});
