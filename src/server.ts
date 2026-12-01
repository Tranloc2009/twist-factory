
import {createServer} from 'node:http';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {createReadStream} from 'node:fs';
import {access,mkdir,readFile,readdir,stat,writeFile} from 'node:fs/promises';
import {extname,join,resolve,sep} from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {root,dataDir,defaultOutput,loadJson,saveJson,cloudMode,studioHost} from './io.ts';
import {actionJob,backupList,createBackup,restoreBackup,changeSettings,closeQueue,enqueue,findJob,health,importsDir,packaged,queueView,resumeStartup,revise,setPause} from './queue.ts';
import {promptTemplate,requestSchema} from './story.ts';
import {detectFormat,importScript} from './import-formats.ts';
import type {ImportFormat} from './import-formats.ts';
import {createManifest,validateManifest} from './manifest.ts';
import type {ManifestAsset,ManifestScene} from './manifest.ts';
import {assetCategories} from './manifest.ts';
import {checkTikTokProfile,generateMetadata,TIKTOK_PROFILES} from './export.ts';
import {buildCover,EXPORT_PRESETS} from './render.ts';
import {renderCacheStats} from './incremental.ts';
import {assetMime,deleteAsset,getAsset,importAsset,libraryDir,listAssets,probePng,readAssetFile} from './library.ts';
import type {AssetCategory} from './manifest.ts';
import {createCharacter,deleteCharacter,getCharacter,listCharacters,updateCharacter} from './characters.ts';
import type {CharacterInput} from './characters.ts';
import {toolkitItems} from './toolkit.ts';
import {SFX_CATALOG} from './mixer.ts';
import {SUBTITLE_PRESETS} from './subtitles.ts';
import {validateStory,shots,moves} from './schema.ts';
import type {Story} from './schema.ts';
import {pacingProfiles} from './pacing.ts';
import {describeMachineProfile} from './machine.ts';
import {decodeWav} from './voice.ts';
import {maxBackgroundBytes,storeBackground} from './background.ts';
// --- Analytics + dashboard (Phase I) -------------------------------------------
import {analyticsCsv,deleteEpisode,deleteSnapshot,episodeMetaSchema,loadAnalytics,metricSnapshotSchema,summarizeAnalytics,upsertEpisode,upsertSnapshot} from './analytics.ts';
import type {SnapshotLabel} from './analytics.ts';
import {buildDashboard} from './dashboard.ts';
import type {ProductionManifest} from './manifest.ts';
import type {ManifestOptions} from './manifest.ts';
const rawPort=process.env.PORT??process.env.TWIST_PORT;
const port=rawPort===undefined||rawPort.trim()===''?4177:Number(rawPort);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Cổng Studio không hợp lệ.');
// Cloud: host cấp PORT thì bind 0.0.0.0 để host kiểm tra sống và proxy được
// vào container; local không đặt PORT thì vẫn loopback như trước (AGENTS.md).
const host=studioHost();
const cloud=cloudMode();
const site='http://127.0.0.1:'+port;
const allowedHosts=new Set(['127.0.0.1:'+port,'localhost:'+port]);
const hostOf=(value?:string)=>value?.replace(/^https?:\/\//,'').split('/')[0];
const dist=join(root,'dist');
const files=new Set(['final.mp4','preview.mp4','thumbnail.png','cover.png','contact-sheet.png','subtitles.srt','subtitles.vtt','audio-report.json','script.txt','script.md','story.json','production-manifest.json','tiktok-caption.txt','hashtags.txt','asset-licenses.json','render-info.json','storyboard.json','metadata.json','licenses.json','quality-report.json']);
const mediaTypes:Record<string,string>={'.mp4':'video/mp4','.png':'image/png','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.txt':'text/plain; charset=utf-8','.srt':'application/x-subrip; charset=utf-8','.vtt':'text/vtt; charset=utf-8','.svg':'image/svg+xml'};
function json(res:ServerResponse,value:unknown,status=200){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(value));
}
async function body(req:IncomingMessage,max=128000){
  const chunks:Buffer[]=[];let length=0;
  for await(const chunk of req){length+=chunk.length;if(length>max)throw Error('Dữ liệu gửi lên quá lớn.');chunks.push(chunk);}
  return Buffer.concat(chunks);
}
async function requestJSON(req:IncomingMessage,max=128000){return JSON.parse((await body(req,max)).toString('utf8')) as unknown;}

async function sendFile(req:IncomingMessage,res:ServerResponse,path:string,download=false){
  const info=await stat(path).catch(()=>undefined);
  if(!info?.isFile())return json(res,{error:'Không tìm thấy tệp.'},404);
  const mime=mediaTypes[extname(path)]??'application/octet-stream';
  const disposition=download?{'Content-Disposition':'attachment; filename="'+path.split(sep).at(-1)+'"'}:{};
  const range=typeof req.headers.range==='string'&&mime==='video/mp4'?req.headers.range.match(/^bytes=(\d*)-(\d*)$/):null;
  if(range){
    const start=range[1]?Number(range[1]):Math.max(0,info.size-Number(range[2]));
    const end=range[1]&&range[2]?Math.min(Number(range[2]),info.size-1):info.size-1;
    if(start>=info.size||end<start){res.writeHead(416,{'Content-Range':'bytes */'+info.size});res.end();return;}
    res.writeHead(206,{'Content-Type':mime,'Accept-Ranges':'bytes','Content-Range':'bytes '+start+'-'+end+'/'+info.size,'Content-Length':end-start+1,...disposition});
    if(req.method==='HEAD'){res.end();return;}
    const stream=createReadStream(path,{start,end});
    stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);return;
  }
  res.writeHead(200,{'Content-Type':mime,'Content-Length':info.size,...disposition});
  if(req.method==='HEAD'){res.end();return;}
  const stream=createReadStream(path);
  stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
}
async function diskUsage(){
  const state=queueView();
  const dirs=new Set([...state.jobs.filter(j=>j.status==='completed').map(j=>j.dir),
    ...['episode-0001','episode-0002'].map(id=>join(defaultOutput,id))]);
  let bytes=0;
  for(const dir of dirs){
    const entries=await readdir(dir,{withFileTypes:true}).catch(()=>[]);
    for(const entry of entries)if(entry.isFile()&&files.has(entry.name))bytes+=(await stat(join(dir,entry.name)).catch(()=>undefined))?.size??0;
  }
  return bytes;
}
const jobAction=z.object({action:z.enum(['cancel','retry','skip','approve'])});
const settingsInput=z.object({language:z.enum(['vi','en']).optional(),outputDir:z.string().min(3).max(240).optional(),onboarded:z.boolean().optional()});
const revisionInput=z.object({script:z.string().max(65000).optional(),voice:z.enum(['narrator','bright','low']).optional(),preview:z.boolean().optional()});

/** Input chung cho tạo mới (POST) và cập nhật (PUT) production project.
 *  Mọi trường trừ story đều optional — PUT chỉ gửi phần thay đổi, phần còn
 *  lại lấy từ manifest đã lưu. */
const projectInputSchema=z.object({story:z.unknown(),profile:z.enum(['tiktok-discovery','tiktok-story','creator-rewards','serialized']).optional(),
  quality:z.enum(['preview','standard','high']).optional(),targetSeconds:z.union([z.literal(30),z.literal(45),z.literal(60)]).optional(),
  fps:z.union([z.literal(30),z.literal(60)]).optional(),
  series:z.object({name:z.string().max(90).optional(),season:z.number().int().min(1).max(99).optional(),episode:z.number().int().min(1).max(999).optional()}).optional(),
  cover:z.object({frameSeconds:z.number().min(0).max(600).optional(),title:z.string().max(90).optional(),fontAssetId:z.string().max(120).optional(),
    color:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),position:z.enum(['top','center','bottom']).optional()}).optional(),
  voice:z.enum(['narrator','bright','low']).optional(),subtitleStyle:z.string().optional(),language:z.enum(['vi','en']).optional(),
  scenes:z.array(z.object({sceneId:z.string(),backgroundAsset:z.string().max(200).optional(),midgroundAsset:z.string().max(200).optional(),foregroundAsset:z.string().max(200).optional(),overlayAssets:z.array(z.string().max(200)).max(5).optional(),characterAssets:z.array(z.string().max(200)).max(3).optional(),notes:z.string().max(200).optional(),
  sfxAssets:z.array(z.string().max(120)).max(5).optional(),
  parallax:z.object({background:z.number().min(0).max(2).optional(),midground:z.number().min(0).max(2).optional(),character:z.number().min(0).max(2).optional(),foreground:z.number().min(0).max(2).optional()}).optional(),
  lighting:z.object({preset:z.enum(['night','day','neon','flicker','window','phone']).optional(),intensity:z.number().min(0).max(1.5).optional(),flicker:z.boolean().optional()}).optional(),
  continuity:z.object({inherit:z.boolean().optional(),overrides:z.record(z.string(),z.object({x:z.number().min(65).max(475).optional(),facing:z.enum(['left','right']).optional()}))}).optional(),
  camera:z.object({shot:z.enum(shots).optional(),move:z.enum(moves).optional()}).optional()})).optional(),
  pacing:z.object({profile:z.enum(pacingProfiles).optional(),sceneSeconds:z.record(z.string(),z.number().min(1.5).max(18)).optional()}).optional(),
  audio:z.object({narrationVolume:z.number().min(0).max(1.5).optional(),dialogueVolume:z.number().min(0).max(1.5).optional(),musicVolume:z.number().min(0).max(1.5).optional(),ambienceVolume:z.number().min(0).max(1.5).optional(),sfxVolume:z.number().min(0).max(1.5).optional(),
    ducking:z.object({enabled:z.boolean().optional(),amount:z.number().min(0).max(0.95).optional(),attackSec:z.number().min(0.02).max(1).optional(),releaseSec:z.number().min(0.02).max(2).optional()}).optional(),
    musicAssetId:z.string().max(120).optional()}).optional(),
  subtitles:z.object({preset:z.string().optional(),fontAssetId:z.string().max(120).optional(),position:z.enum(['bottom','top']).optional(),
    edits:z.array(z.object({sceneId:z.string(),cueIndex:z.number().int().min(0).max(50),text:z.string().max(200).optional(),startSec:z.number().min(0).max(18).optional(),endSec:z.number().min(0).max(18).optional()})).max(100).optional()}).optional(),
  assets:z.array(z.object({id:z.string(),name:z.string(),category:z.string(),fileType:z.string(),size:z.number(),sha256:z.string(),source:z.enum(['import','builtin','user']),license:z.string().optional(),commercialUse:z.enum(['yes','no','unknown']).optional(),characterId:z.string().optional(),tags:z.array(z.string()).optional(),width:z.number().optional(),height:z.number().optional(),durationSec:z.number().optional(),hasAlpha:z.boolean().optional()})).optional()});
type ProjectInput=z.infer<typeof projectInputSchema>;
const mapInputScenes=(scenes:NonNullable<ProjectInput['scenes']>):ManifestScene[]=>scenes.map(s=>({sceneId:s.sceneId,backgroundAsset:s.backgroundAsset??'',midgroundAsset:s.midgroundAsset??'',foregroundAsset:s.foregroundAsset??'',overlayAssets:s.overlayAssets??[],characterAssets:s.characterAssets??[],notes:s.notes??'',sfxAssets:s.sfxAssets??[],parallax:s.parallax??{},lighting:{preset:s.lighting?.preset,intensity:s.lighting?.intensity??1,flicker:s.lighting?.flicker},continuity:{inherit:s.continuity?.inherit??false,overrides:s.continuity?.overrides??{}},camera:s.camera??{}}));
const mapInputAssets=(assets:NonNullable<ProjectInput['assets']>):ManifestAsset[]=>assets.map(a=>({...a,license:a.license??'',commercialUse:a.commercialUse??'unknown',tags:a.tags??[]})) as ManifestAsset[];
function manifestOptionsFromInput(input:ProjectInput):ManifestOptions{
  return {profile:input.profile,quality:input.quality,targetSeconds:input.targetSeconds,
    fps:input.fps,series:input.series,cover:input.cover,
    voice:input.voice,subtitleStyle:(input.subtitleStyle??input.subtitles?.preset) as Story['subtitleStyle']|undefined,language:input.language,
    scenes:input.scenes?mapInputScenes(input.scenes):undefined,
    pacing:input.pacing,
    audio:input.audio,
    subtitles:input.subtitles?{preset:input.subtitles.preset as Story['subtitleStyle']|undefined,fontAssetId:input.subtitles.fontAssetId,position:input.subtitles.position,edits:input.subtitles.edits}:undefined,
    assets:input.assets?mapInputAssets(input.assets):undefined};
}
const server=createServer(async (req,res)=>{
  try{
    const method=req.method;
    const url=new URL(req.url??'/',site);
    // Kiểm tra sống cho host cloud (Railway/Render/Fly): trả 200, không lộ
    // thông tin nhạy cảm, không cần qua kiểm tra Host.
    if((method==='GET'||method==='HEAD')&&url.pathname==='/health'){
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      if(method==='HEAD'){res.end();return;}
      res.end(JSON.stringify({ok:true,service:'twist-factory',status:'running'}));
      return;
    }
    // Local: chỉ nhận Host loopback. Cloud: Host là tên miền công khai của
    // host nên chấp nhận mọi Host; kiểm tra nguồn (origin) cho POST vẫn giữ.
    if(!req.headers.host||(!cloud&&!allowedHosts.has(req.headers.host)))return json(res,{error:'Studio chỉ mở trên máy này.'},403);
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; media-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
    if(method==='POST'){
      // Cloud: Studio mở qua tên miền công khai của host/proxy (Codespaces,
      // Railway...), Host có thể bị proxy viết lại thành localhost nên không
      // so sánh Origin với Host nữa; ai có link vốn đã dùng được Studio.
      if(!cloud&&req.headers.origin&&!allowedHosts.has(hostOf(req.headers.origin)??'')&&hostOf(req.headers.origin)!==req.headers.host)return json(res,{error:'Nguồn yêu cầu không hợp lệ.'},403);
      if(req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin')return json(res,{error:'Hành động phải đến từ Studio.'},403);
    }
    // Cloud: không lộ đường dẫn tuyệt đối trên máy chủ qua /api/identity.
    if(method==='GET'&&url.pathname==='/api/identity')return json(res,cloud?{name:'Twist Factory'}:{name:'Twist Factory',project:root});
    if(method==='POST'&&url.pathname==='/api/shutdown'){
      const token=process.env.TWIST_LAUNCHER_TOKEN;
      if(!token||req.headers['x-studio-launcher']!==token)return json(res,{error:'Cần khởi chạy bằng launcher.'},403);
      json(res,{ok:true});
      void shutdown();
      return;
    }
    if(method==='GET'&&url.pathname==='/api/state'){
      const [service,examples,bytes]=await Promise.all([health(),packaged(),diskUsage()]);
      return json(res,{...queueView(),health:service,examples,bytes});
    }
    if(method==='GET'&&url.pathname==='/api/backups')return json(res,await backupList());
    if(method==='POST'&&url.pathname==='/api/backups')return json(res,await createBackup(),201);
    if(method==='POST'&&url.pathname==='/api/restore'){
      const restore=z.object({id:z.uuid()}).parse(await requestJSON(req));
      return json(res,await restoreBackup(restore.id));
    }
    if(method==='GET'&&url.pathname==='/api/prompt')return json(res,{template:promptTemplate});
    if(method==='GET'&&url.pathname==='/api/toolkit')return json(res,{items:toolkitItems()});
    // --- Âm thanh + phụ đề (Phase F) -------------------------------------------
    if(method==='GET'&&url.pathname==='/api/sfx')return json(res,{items:SFX_CATALOG});
    if(method==='GET'&&url.pathname==='/api/subtitle-presets')return json(res,{items:Object.values(SUBTITLE_PRESETS)});
    // --- Hồ sơ TikTok + metadata (Phase G) -------------------------------------
    if(method==='GET'&&url.pathname==='/api/profiles')return json(res,{items:Object.values(TIKTOK_PROFILES)});
    if(method==='GET'&&url.pathname==='/api/export/presets')return json(res,{items:EXPORT_PRESETS});
    // --- Cache render tăng dần (Phase H) ---------------------------------------
    if(method==='GET'&&url.pathname==='/api/render-cache')return json(res,await renderCacheStats());
    // --- Dashboard Tổng quan (Phase I): gom dữ liệu thật, không bịa số --------
    if(method==='GET'&&url.pathname==='/api/dashboard'){
      const [service,examples,bytes,cache,assets,characters]=await Promise.all([health(),packaged(),diskUsage(),renderCacheStats(),listAssets(),listCharacters()]);
      const view=queueView();
      const qcById:Record<string,{pass:boolean;mandatoryFailed:string[];warnings:number;duration?:number}|null>={};
      const ids=new Set([...view.jobs.filter(j=>j.status==='completed').map(j=>j.id),...examples.map(e=>e.id)]);
      for(const id of ids){
        const job=view.jobs.find(j=>j.id===id);
        const dir=job?.dir??(/^episode-000[12]$/.test(id)?join(defaultOutput,id):undefined);
        if(!dir)continue;
        const report=await loadJson<{pass:boolean;mandatoryFailed:string[];warnings:string[];duration?:number}|null>(join(dir,'quality-report.json'),null).catch(()=>null);
        qcById[id]=report?{pass:report.pass,mandatoryFailed:report.mandatoryFailed??[],warnings:report.warnings?.length??0,duration:report.duration}:null;
      }
      return json(res,buildDashboard({jobs:view.jobs,examples,assets:assets.length,characters:characters.length,
        cache,storageBytes:bytes,qcById,rendererReady:service.renderer.ready,voiceVi:service.voice.vi}));
    }
    // --- TikTok Analytics (Phase I): số liệu nhập tay, lưu local --------------
    if(method==='GET'&&url.pathname==='/api/analytics'){
      const store=await loadAnalytics();
      return json(res,{episodes:store.episodes,summary:summarizeAnalytics(store.episodes)});
    }
    if(method==='GET'&&url.pathname==='/api/analytics/export'){
      const store=await loadAnalytics();
      res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="tiktok-analytics.csv"','Cache-Control':'no-store'});
      res.end(analyticsCsv(store.episodes));return;
    }
    if(method==='POST'&&url.pathname==='/api/analytics/episodes'){
      const meta=episodeMetaSchema.parse(await requestJSON(req));
      return json(res,await upsertEpisode(meta),201);
    }
    const analyticsEpisode=url.pathname.match(/^\/api\/analytics\/episodes\/([a-z0-9-]{1,120})$/);
    if(method==='DELETE'&&analyticsEpisode){
      if(!await deleteEpisode(analyticsEpisode[1]))return json(res,{error:'Không tìm thấy tập này trong Analytics.'},404);
      return json(res,{ok:true});
    }
    if(method==='POST'&&url.pathname==='/api/analytics/snapshots'){
      const snap=metricSnapshotSchema.parse(await requestJSON(req));
      return json(res,await upsertSnapshot(snap),201);
    }
    const analyticsSnap=url.pathname.match(/^\/api\/analytics\/snapshots\/([a-z0-9-]{1,120})\/(24h|72h|7d)$/);
    if(method==='DELETE'&&analyticsSnap){
      if(!await deleteSnapshot(analyticsSnap[1],analyticsSnap[2] as SnapshotLabel))return json(res,{error:'Không tìm thấy snapshot này.'},404);
      return json(res,{ok:true});
    }
    if(method==='POST'&&url.pathname==='/api/metadata'){
      const input=z.object({story:z.unknown(),profile:z.enum(['tiktok-discovery','tiktok-story','creator-rewards','serialized']).optional(),
        seriesName:z.string().max(90).optional(),episodeNumber:z.number().int().min(1).max(999).optional()}).parse(await requestJSON(req));
      const story=validateStory(input.story);
      const durationSec=story.scenes.reduce((n,s)=>n+s.seconds,0);
      return json(res,{...generateMetadata(story,{profile:input.profile,seriesName:input.seriesName,episodeNumber:input.episodeNumber}),
        plannedSeconds:durationSec,profileCheck:checkTikTokProfile(story,durationSec,input.profile??'tiktok-discovery',{seriesName:input.seriesName})});
    }
    // --- Thư viện tài nguyên (Phase C) -----------------------------------------
    if(method==='GET'&&url.pathname==='/api/library'){
      const category=url.searchParams.get('category');
      const tag=url.searchParams.get('tag')??undefined;
      const characterId=url.searchParams.get('character')??undefined;
      const q=url.searchParams.get('q')??undefined;
      if(category&&!(assetCategories as readonly string[]).includes(category))return json(res,{error:'Danh mục asset không hợp lệ.'},400);
      return json(res,await listAssets({category:category as AssetCategory|undefined,tag,characterId,q}));
    }
    if(method==='POST'&&url.pathname==='/api/library'){
      const header=(name:string)=>typeof req.headers[name]==='string'?decodeURIComponent(req.headers[name] as string):'';
      const filename=header('x-asset-name');
      if(!filename)throw Error('Thiếu tên file (header X-Asset-Name).');
      const category=z.enum(assetCategories).parse(header('x-asset-category')||'background');
      const tags=header('x-asset-tags').split(',').map(t=>t.trim()).filter(Boolean);
      const commercial=header('x-asset-commercial') as 'yes'|'no'|'unknown';
      const result=await importAsset({buffer:await body(req,64*1024*1024),filename,category,tags,
        characterId:header('x-asset-character')||undefined,license:header('x-asset-license'),
        commercialUse:['yes','no','unknown'].includes(commercial)?commercial:'unknown'});
      return json(res,{asset:result.asset,duplicate:result.duplicate},201);
    }
    const libraryFile=url.pathname.match(/^\/api\/library\/file\/([a-f0-9-]{36})$/);
    if((method==='GET'||method==='HEAD')&&libraryFile){
      const {asset,buffer}=await readAssetFile(libraryFile[1]);
      res.writeHead(200,{'Content-Type':assetMime(asset),'Content-Length':buffer.length,'Cache-Control':'no-store'});
      if(method==='HEAD'){res.end();return;}
      res.end(buffer);return;
    }
    const libraryItem=url.pathname.match(/^\/api\/library\/([a-f0-9-]{36})$/);
    if(method==='GET'&&libraryItem)return json(res,await getAsset(libraryItem[1]));
    if(method==='DELETE'&&libraryItem){await deleteAsset(libraryItem[1]);return json(res,{ok:true});}
    // --- Character Bible (Phase C) ----------------------------------------------
    if(method==='GET'&&url.pathname==='/api/characters')return json(res,await listCharacters());
    if(method==='POST'&&url.pathname==='/api/characters'){
      const input=await requestJSON(req) as CharacterInput;
      return json(res,await createCharacter(input),201);
    }
    const characterItem=url.pathname.match(/^\/api\/characters\/([a-z0-9-]{1,60})$/);
    if(method==='GET'&&characterItem)return json(res,await getCharacter(characterItem[1]));
    if(method==='PUT'&&characterItem){
      const input=await requestJSON(req) as Partial<CharacterInput>;
      return json(res,await updateCharacter(characterItem[1],input));
    }
    if(method==='DELETE'&&characterItem){await deleteCharacter(characterItem[1]);return json(res,{ok:true});}
    if(method==='POST'&&url.pathname==='/api/import'){
      const input=z.object({filename:z.string().max(200).optional(),format:z.enum(['json','markdown','txt','srt','vtt','docx','zip']).optional(),
        content:z.string().max(32*1024*1024),encoding:z.enum(['text','base64']).default('text'),
        language:z.enum(['vi','en']).optional(),genre:z.string().optional(),style:z.string().optional(),
        seconds:z.union([z.literal(30),z.literal(45),z.literal(60)]).optional(),voice:z.enum(['narrator','bright','low']).optional(),
        subtitleStyle:z.string().optional()}).parse(await requestJSON(req,32*1024*1024));
      const request=requestSchema.parse({mode:'import',script:input.encoding==='text'?input.content:'',language:input.language??'vi',
        genre:input.genre??'Mystery',style:input.style??'cinematic',seconds:input.seconds??45,voice:input.voice??'narrator',
        subtitleStyle:input.subtitleStyle??'cinematic'});
      const format:ImportFormat=input.format??detectFormat(input.filename,input.encoding==='text'?input.content:'');
      const result=await importScript({name:input.filename,text:input.encoding==='text'?input.content:undefined,
        data:input.encoding==='base64'?Buffer.from(input.content,'base64'):undefined,format},request);
      // Asset trong gói ZIP được lưu thật vào Thư viện (Phase C) thay vì chỉ ghi nhận tên.
      const libraryAssets:{id:string;name:string;category:string;duplicate:boolean}[]=[];
      const zipCat:Record<string,AssetCategory>={background:'background',character:'character',prop:'prop',music:'music',voice:'voice',sfx:'sfx',video:'video',other:'overlay'};
      if(result.assetData?.length){
        for(const item of result.assetData){
          const meta=result.assets?.find(a=>a.name===item.name);
          try{
            const stored=await importAsset({buffer:item.data,filename:item.name.split('/').at(-1)??item.name,
              category:zipCat[meta?.category??'other']??'overlay'});
            libraryAssets.push({id:stored.asset.id,name:stored.asset.name,category:stored.asset.category,duplicate:stored.duplicate});
          }catch(error){
            result.warnings.push({code:'asset-khong-luu-duoc',message:`Asset “${item.name}” không lưu vào Thư viện được: ${error instanceof Error?error.message:String(error)}`,suggestion:'Nhập riêng file này ở mục Thư viện để xem lỗi chi tiết.'});
          }
        }
      }
      const {assetData: _assetData, ...publicResult}=result;
      return json(res,{...publicResult,libraryAssets});
    }
    const projectsDir=join(dataDir,'projects');
    if(method==='GET'&&url.pathname==='/api/projects'){
      const entries=await readdir(projectsDir,{withFileTypes:true}).catch(()=>[]);
      const list=[];
      for(const entry of entries){
        if(!entry.isDirectory()||!/^[a-f0-9-]{36}$/.test(entry.name))continue;
        const manifest=await loadJson<{title:string;updatedAt:string;storyHash:string;storyTitle:string}|null>(join(projectsDir,entry.name,'production-manifest.json'),null).catch(()=>null);
        if(manifest)list.push({id:entry.name,title:manifest.title,storyTitle:manifest.storyTitle,updatedAt:manifest.updatedAt,storyHash:manifest.storyHash});
      }
      return json(res,list.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)));
    }
    if(method==='POST'&&url.pathname==='/api/projects'){
      const input=projectInputSchema.parse(await requestJSON(req));
      const story=validateStory(input.story);
      const manifest=createManifest(story,manifestOptionsFromInput(input));
      const validated=validateManifest(manifest);
      const dir=join(projectsDir,validated.projectId);
      await mkdir(dir,{recursive:true});
      await saveJson(join(dir,'story.json'),story);
      await saveJson(join(dir,'production-manifest.json'),validated);
      return json(res,{id:validated.projectId,manifest:validated},201);
    }
    // --- Đọc / cập nhật một project (Phase I: Storyboard editor) ---------------
    const projectItem=url.pathname.match(/^\/api\/projects\/([a-f0-9-]{36})$/);
    if(method==='GET'&&projectItem){
      const dir=join(projectsDir,projectItem[1]);
      const story=await loadJson<Story|null>(join(dir,'story.json'),null);
      const manifest=await loadJson<ProductionManifest|null>(join(dir,'production-manifest.json'),null);
      if(!story||!manifest)return json(res,{error:'Không tìm thấy project.'},404);
      return json(res,{id:projectItem[1],story,manifest});
    }
    if(method==='PUT'&&projectItem){
      const input=projectInputSchema.parse(await requestJSON(req));
      const dir=join(projectsDir,projectItem[1]);
      const existing=await loadJson<ProductionManifest|null>(join(dir,'production-manifest.json'),null);
      if(!existing)return json(res,{error:'Không tìm thấy project.'},404);
      const story=validateStory(input.story);
      // Trường nào không gửi thì giữ nguyên từ manifest đã lưu; story mới thì
      // hash mới được tính lại trong createManifest.
      const options=manifestOptionsFromInput(input);
      const manifest=createManifest(story,{
        ...options,
        profile:options.profile??existing.render.profile,
        quality:options.quality??existing.render.quality,
        targetSeconds:options.targetSeconds??existing.render.targetSeconds,
        fps:options.fps??existing.render.fps,
        series:options.series??existing.series,
        cover:options.cover??existing.cover,
        voice:options.voice??existing.render.voice,
        subtitleStyle:options.subtitleStyle??existing.render.subtitleStyle,
        language:options.language??existing.render.language,
        scenes:options.scenes??existing.scenes,
        pacing:options.pacing??existing.pacing,
        audio:options.audio??existing.audio,
        subtitles:options.subtitles??existing.subtitles,
        assets:options.assets??existing.assets,
        projectId:projectItem[1],
        createdAt:existing.createdAt,
      });
      const validated=validateManifest(manifest);
      await saveJson(join(dir,'story.json'),story);
      await saveJson(join(dir,'production-manifest.json'),validated);
      return json(res,{id:validated.projectId,manifest:validated});
    }
    if(method==='POST'&&url.pathname==='/api/jobs')return json(res,{ids:await enqueue(requestSchema.parse(await requestJSON(req)))},201);
    if(method==='POST'&&url.pathname==='/api/settings'){await changeSettings(settingsInput.parse(await requestJSON(req)));return json(res,{ok:true});}
    if(method==='POST'&&url.pathname==='/api/pause'){
      const update=z.object({paused:z.boolean()}).parse(await requestJSON(req));await setPause(update.paused);return json(res,{ok:true});
    }
    if(method==='POST'&&url.pathname==='/api/background'){
      const mime=req.headers['content-type']??'';
      return json(res,{id:await storeBackground(await body(req,maxBackgroundBytes),mime)},201);
    }
    if(method==='POST'&&url.pathname==='/api/audio'){
      const buffer=await body(req,8*1024*1024);
      decodeWav(buffer);
      const id=randomUUID();await mkdir(importsDir,{recursive:true});
      await writeFile(join(importsDir,id+'.wav'),buffer);
      return json(res,{id},201);
    }
    const jobRoute=url.pathname.match(/^\/api\/jobs\/([a-z0-9-]{10,40})\/(action|revision|folder|cover)$/);
    if(method==='POST'&&jobRoute){
      const [,id,route]=jobRoute;
      if(route==='cover'){
        const job=findJob(id);
        const dir=job?.dir??(/^episode-000[12]$/.test(id)?join(defaultOutput,id):undefined);
        if(!dir)throw Error('Không tìm thấy thư mục phim.');
        await access(dir);
        const input=z.object({frameSeconds:z.number().min(0).max(600).optional(),title:z.string().max(90).optional(),
          fontAssetId:z.string().max(120).optional(),color:z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
          position:z.enum(['top','center','bottom']).optional(),pngBase64:z.string().max(12*1024*1024).optional()}).parse(await requestJSON(req,12*1024*1024));
        const outFile=join(dir,'cover.png');
        if(input.pngBase64){
          // Ảnh cover vẽ bằng trình duyệt (Cover editor): kiểm tra đúng PNG,
          // đúng kích thước rồi mới lưu — không tin dữ liệu gửi lên.
          const buffer=Buffer.from(input.pngBase64,'base64');
          if(buffer.length<8||buffer.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('File gửi lên không phải ảnh PNG.');
          const info=probePng(buffer);
          if(info.width>1080||info.height>1920||info.width<100||info.height<100)throw Error('Ảnh cover phải từ 100×100 đến 1080×1920.');
          await writeFile(outFile,buffer);
          return json(res,{ok:true,withTitle:true,fromEditor:true});
        }
        const videoFile=await access(join(dir,'final.mp4')).then(()=>join(dir,'final.mp4'),()=>join(dir,'preview.mp4'));
        await access(videoFile);
        const qualityReport=await loadJson<{duration:number}|null>(join(dir,'quality-report.json'),null);
        const frameSeconds=input.frameSeconds??undefined;
        if(frameSeconds!==undefined&&qualityReport&&frameSeconds>=qualityReport.duration)throw Error('Thời điểm lấy khung vượt quá thời lượng phim ('+qualityReport.duration.toFixed(1)+'s).');
        let fontFile:string|undefined;
        if(input.fontAssetId){
          const asset=await getAsset(input.fontAssetId);
          if(asset.category!=='font')throw Error('Asset chọn làm font cover phải thuộc danh mục font.');
          fontFile=join(libraryDir,asset.fileName);
        }
        const cover=await buildCover({videoFile,outFile,frameSeconds:frameSeconds??(qualityReport?qualityReport.duration/2:5),
          title:input.title,fontFile,color:input.color,position:input.position});
        return json(res,{ok:true,...cover});
      }
      if(route==='action'){const input=jobAction.parse(await requestJSON(req));await actionJob(id,input.action);return json(res,{ok:true});}
      if(route==='revision')return json(res,{ids:await revise(id,revisionInput.parse(await requestJSON(req)))},201);
      const dir=findJob(id)?.dir??(/^episode-000[12]$/.test(id)?join(defaultOutput,id):undefined);
      if(!dir)throw Error('Không tìm thấy thư mục phim.');
      await access(dir);
      const explorer=spawn(join(process.env.SystemRoot??'C:\\Windows','explorer.exe'),[dir],{detached:true,windowsHide:true,stdio:'ignore'});
      explorer.on('error',console.error);explorer.unref();
      return json(res,{ok:true});
    }
    const media=url.pathname.match(/^\/media\/([a-z0-9-]{10,40})\/([a-z0-9.-]+)$/);
    if((method==='GET'||method==='HEAD')&&media){
      const [,id,file]=media;
      const job=findJob(id);
      const dir=job?.status==='completed'?job.dir:!job&&/^episode-000[12]$/.test(id)?join(defaultOutput,id):undefined;
      if(!dir||!files.has(file))return json(res,{error:'Không tìm thấy tệp.'},404);
      return await sendFile(req,res,join(dir,file),url.searchParams.has('download'));
    }
    if(url.pathname.startsWith('/api/'))return json(res,{error:'Không có chức năng này.'},404);
    if(method==='GET'||method==='HEAD'){
      const asset=resolve(dist,'.'+url.pathname);
      if(url.pathname.startsWith('/assets/')&&asset.startsWith(dist+sep))return await sendFile(req,res,asset);
      return await sendFile(req,res,join(dist,'index.html'));
    }
    return json(res,{error:'Yêu cầu không hợp lệ.'},405);
  }catch(error){
    if(res.headersSent){res.end();return;}
    const detail=error instanceof z.ZodError?error.issues.slice(0,3).map(i=>i.path.join('.')+' · '+i.message).join(' / '):
      error instanceof Error?error.message:String(error);
    json(res,{error:detail},400);
  }
});
await access(join(dist,'index.html')).catch(()=>{throw Error('Chưa có giao diện Studio. Chạy Setup-Studio.cmd.');});
await mkdir(dataDir,{recursive:true});
server.on('error',(error)=>{console.error(error.message);process.exitCode=1;});
server.listen(port,host,()=>{resumeStartup();console.log('TWIST FACTORY http://'+host+':'+port+(cloud?' (cloud mode: bind 0.0.0.0, cổng từ PORT)':''));console.log(describeMachineProfile());});
async function shutdown(){
  server.close();
  await closeQueue();
  process.exit(0);
}
process.once('SIGINT',()=>void shutdown());
process.once('SIGTERM',()=>void shutdown());
if(process.platform==='win32')process.once('SIGBREAK',()=>void shutdown());
