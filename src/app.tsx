
import React,{useEffect,useRef,useState} from 'react';
import type {FormEvent,ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {themes,styles,subtitleStyles,profiles,shots,moves,actions,emotions,validateStory} from './schema.ts';
import type {Film,Story} from './schema.ts';
import {castLibrary,locationsLibrary} from './assets.ts';
import type {ProductionManifest} from './manifest.ts';
import {suggestShot,DIRECTOR_SHOT_NAMES,DIRECTOR_MOVE_NAMES} from './director.ts';
import {PACING_PARAMS,pacingProfiles} from './pacing.ts';
import type {Status} from './queue.ts';
import './style.css';

const nav=[['overview','Tổng quan','home'],['import','Nhập kịch bản','download'],['create','Tạo sản xuất','spark'],['storyboard','Storyboard','board'],['library','Thư viện tài nguyên','grid'],['audio','Audio Studio','music'],['queue','Hàng đợi render','list'],['films','Phim của tôi','film'],['analytics','TikTok Analytics','chart'],['settings','Cài đặt','settings']] as const;
type Page=Exclude<typeof nav[number][0],'import'>;
type Episode={id:string;episodeId?:string;dir?:string;title?:string;genre?:string;language?:'vi'|'en';duration?:number;
  request:{preview:boolean};status:Status;stage?:Status;approved?:boolean;sample?:boolean;progress?:number;error?:string;logs?:{time:string;text:string}[]};
type Snapshot={paused:boolean;jobs:Episode[];examples:Episode[];bytes:number;
  settings:{language:'vi'|'en';outputDir:string;onboarded:boolean};
  health:{renderer:{ready:boolean;browser:string|null};voice:{vi:string;en:string}}};
const labels:Record<Status,string>={queued:'Đang chờ',writing:'Đang viết',validating:'Kiểm tra kịch bản',storyboarding:'Lập phân cảnh',audio:'Tạo âm thanh',compiling:'Chốt timeline',rendering:'Đang dựng',quality:'Kiểm tra video',completed:'Hoàn thành',failed:'Lỗi',paused:'Tạm dừng',canceled:'Đã hủy',skipped:'Đã bỏ qua'};
const genreNames=['Bí ẩn','Kinh dị tâm lý','Khoa học viễn tưởng','Bí ẩn kinh dị','Tình cảm','Du hành thời gian','Bí ẩn học đường','Chuyện đô thị','Siêu nhiên','Trinh thám','Hài bất ngờ'];
const styleNames=['Cinematic Motion Comic','Dark Mystery','Stylized 2.5D','Colorful Cartoon'];
const subtitleNames=['Điện ảnh','Tối giản','Karaoke','Chữ đậm','Kinetic','Tô từ','Tập trung thoại'];
const voiceNames=['Giọng kể','Giọng sáng','Giọng trầm'];
const active=(status:Status)=>['writing','validating','storyboarding','audio','compiling','rendering','quality'].includes(status);
const duration=(value?:number)=>typeof value==='number'?Math.round(value)+' giây':'—';
const genre=(value?:string)=>genreNames[themes.indexOf(value as typeof themes[number])]??'';
const size=(n:number)=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.round(n/1024)+' KB';
const fileUrl=(e:Episode,file:string)=>'/media/'+e.id+'/'+file;
function Icon({name,size=19}:{name:string;size?:number}){
  const paths:Record<string,string>={
    spark:'M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',
    home:'M3 10l9-7 9 7v10H3z M9 20v-6h6v6',list:'M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1',
    film:'M3 5h18v14H3z M8 5v14M16 5v14M3 10h5m8 0h5M3 14h5m8 0h5',
    grid:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
    settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
    arrow:'M4 12h15m-6-6 6 6-6 6',plus:'M12 4v16M4 12h16',play:'M8 4l13 8-13 8z',
    check:'m4 12 5 5L20 6',pause:'M9 4v16M15 4v16',warning:'M12 4l9 15H3z M12 9v4m0 3h.01',
    disk:'M4 13h16v6H4z M6 13l2-8h8l2 8M7 16h1m3 0h1',
    download:'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
    close:'m6 6 12 12M18 6 6 18',back:'M20 12H5m6 6-6-6 6-6',clock:'M12 4a8 8 0 1 0 .01 0z M12 7v6l4 2',
    chart:'M4 20V10 M10 20V4 M16 20v-7 M2 20h20',music:'M9 18V6l10-2v11 M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zm10-2a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',board:'M4 4h16v16H4z M9 4v16 M15 4v16'
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]??paths.spark}/></svg>;
}
async function api<T>(path:string,value?:unknown,method?:string):Promise<T>{
  const verb=method??(value===undefined?'GET':'POST');
  const response=await fetch(path,verb==='GET'?undefined:{method:verb,headers:{'Content-Type':'application/json'},body:value===undefined?undefined:JSON.stringify(value)});
  if(!response.ok){const error=await response.json().catch(()=>({error:'Không kết nối được Studio.'}));throw Error(error.error??response.statusText);}
  return response.json();
}
type Run=(task:()=>Promise<unknown>,success?:string)=>Promise<void>;
function Badge({status}:{status:Status}){return <span className={'badge '+status}><i/>{labels[status]}</span>;}
function Empty({children}:{children:ReactNode}){return <div className="empty"><Icon name="film" size={27}/>{children}</div>;}
function FilmCard({film,onOpen}:{film:Episode;onOpen:()=>void}){
  const main=film.request.preview?'preview.mp4':'final.mp4';
  return <article className="film-card">
    <button type="button" className="film-image" onClick={onOpen} aria-label={'Xem '+film.title}>
      <img src={fileUrl(film,'thumbnail.png')} alt="" loading="lazy"/>
      <span className="film-play"><Icon name="play" size={18}/></span>
      <span className="film-length">{duration(film.duration)}</span>
    </button>
    <div className="film-data"><span className="film-meta">{[genre(film.genre),film.language==='vi'?'Tiếng Việt':'English',film.request.preview?'Bản xem trước':'Full HD'].filter(Boolean).join(' · ')}</span>
      <button className="text-title" onClick={onOpen}>{film.title}</button>
      <div className="film-foot"><Badge status={film.status}/><a className="icon-btn" href={fileUrl(film,main)+'?download'} title="Tải MP4" aria-label={'Tải '+film.title}><Icon name="download" size={17}/></a></div>
    </div>
  </article>;
}
type DashboardData={counts:{completed:number;active:number;queued:number;failed:number;assets:number;characters:number};
  recent:{id:string;episodeId?:string;title?:string;genre?:string;duration?:number;status:Status;approved?:boolean}[];
  activeJobs:{id:string;episodeId?:string;title?:string;status:Status;progress?:number}[];
  cache:{segments:number;bytes:number;maxBytes:number};storageBytes:number;
  qc:{episodeId:string;title:string;pass:boolean|null;mandatoryFailed:string[];warnings:number;duration?:number}[];
  rendererReady:boolean;voiceVi:string};
function Overview({state,go,open}:{state:Snapshot;go:(page:Page)=>void;open:(e:Episode)=>void}){
  const [dash,setDash]=useState<DashboardData|null>(null);
  useEffect(()=>{void api<DashboardData>('/api/dashboard').then(setDash).catch(()=>{});},[]);
  const all=[...state.jobs.filter(j=>j.status==='completed').reverse(),...state.examples];
  const hero=state.examples[0]??all[0];
  const stats=[
    {label:'Phim hoàn thành',value:all.length,icon:'check',tone:'mint'},
    {label:'Đang sản xuất',value:state.jobs.filter(j=>active(j.status)).length,icon:'spark',tone:'purple'},
    {label:'Đang chờ',value:state.jobs.filter(j=>j.status==='queued'||j.status==='paused').length,icon:'list',tone:'cyan'},
    {label:'Phim lỗi',value:state.jobs.filter(j=>j.status==='failed').length,icon:'warning',tone:'amber'}
  ];
  return <>
    <div className="heading"><div><h1>Tổng quan</h1><p>Quản lý các phim và dây chuyền sản xuất của bạn.</p></div><button className="secondary header-action" onClick={()=>go('queue')}><Icon name="list"/> Hàng đợi</button></div>
    <section className="hero">
      <div className="hero-art" style={hero?{backgroundImage:'url("'+fileUrl(hero,'thumbnail.png')+'")'}:undefined}/>
      <div className="hero-copy"><div className="hero-kicker"><i/> STUDIO HOẠT HÌNH</div>
        <h2>Câu chuyện tiếp theo<br/>bắt đầu tại đây.</h2><p>Từ một ý tưởng đến phim hoạt hình dọc có lồng tiếng, âm thanh và phụ đề.</p>
        <button className="primary hero-btn" onClick={()=>go('create')}><Icon name="plus"/> Tạo phim mới <Icon name="arrow" size={17}/></button>
      </div>
      {hero&&<button className="hero-caption" onClick={()=>open(hero)}><Icon name="play" size={15}/> {hero.title}</button>}
    </section>
    <section className="stats">{stats.map(stat=><button className="stat" key={stat.label} onClick={()=>go(stat.label==='Phim hoàn thành'?'films':'queue')}><span className={'stat-icon '+stat.tone}><Icon name={stat.icon}/></span><span><strong>{stat.value}</strong><small>{stat.label}</small></span><Icon name="arrow" size={16}/></button>)}</section>
    <section className="dashboard-bottom"><div>
      <div className="section-heading"><h2>Phim gần đây</h2>{all.length>0&&<button className="link-btn" onClick={()=>go('films')}>Xem tất cả <Icon name="arrow" size={16}/></button>}</div>
      {all.length?<div className="film-grid compact">{all.slice(0,3).map(film=><FilmCard key={film.id} film={film} onOpen={()=>open(film)}/>)}</div>:<Empty>Phim đã kiểm tra sẽ xuất hiện tại đây.</Empty>}
    </div><div>
      <div className="section-heading"><h2>Trạng thái hệ thống</h2></div>
      <div className="system panel">
        <SystemRow label="Lồng tiếng" ok={Boolean(state.health.voice.vi)} detail={voiceDetail(state.health.voice.vi)}/>
        <SystemRow label="Bộ dựng" ok={state.health.renderer.ready} detail={state.health.renderer.ready?'Sẵn sàng':'Cần kiểm tra'}/>
        <div className="system-row"><span><Icon name="disk" size={15}/> Dung lượng phim</span><small>{size(state.bytes)}</small></div>
        <button type="button" className="link-btn" onClick={()=>go('settings')}>{state.settings.onboarded?'Mở cài đặt':'Thiết lập lần đầu'} <Icon name="arrow" size={16}/></button>
      </div>
    </div></section>
    <section className="dashboard-bottom" style={{marginTop:20}}><div>
      <div className="section-heading"><h2>Thư viện & cache</h2><button className="link-btn" onClick={()=>go('library')}>Mở Thư viện <Icon name="arrow" size={16}/></button></div>
      <div className="system panel">
        <SystemRow label="Tài nguyên trong Thư viện" ok={dash!==null} detail={dash?dash.counts.assets+' asset':'Đang đọc…'}/>
        <SystemRow label="Nhân vật (Character Bible)" ok={dash!==null} detail={dash?dash.counts.characters+' nhân vật':'Đang đọc…'}/>
        <SystemRow label="Segment render đã lưu" ok={dash!==null} detail={dash?dash.cache.segments+' segment · '+size(dash.cache.bytes)+' / '+size(dash.cache.maxBytes):'Đang đọc…'}/>
        <div className="system-row"><span><Icon name="disk" size={15}/> Dung lượng phim</span><small>{size(state.bytes)}</small></div>
      </div>
    </div><div>
      <div className="section-heading"><h2>Kiểm soát chất lượng</h2></div>
      {dash?(dash.qc.length?<div className="system panel">{dash.qc.map(q=>{
        const film=all.find(e=>e.id===q.episodeId);
        return <div className="system-row" key={q.episodeId}><span>{film?<button type="button" className="link-btn" style={{color:'#e7e1f5'}} onClick={()=>open(film)}>{q.title}</button>:q.title}</span><small>{q.pass===null?'Chưa có báo cáo':q.pass?('Đạt · '+q.warnings+' cảnh báo'):('Chưa đạt: '+q.mandatoryFailed.join(', '))}</small></div>;
      })}</div>:<Empty>Chưa có phim hoàn thành để kiểm tra.</Empty>):<p>Đang đọc dữ liệu…</p>}
    </div></section>
  </>;
}
function SystemRow({label,ok,detail}:{label:string;ok:boolean;detail:string}){
  return <div className="system-row"><span><i className={ok?'ready':'waiting'}/>{label}</span><small>{detail}</small></div>;
}
const voiceDetail=(vi:string)=>vi==='edge'?'Edge TTS · Giọng Neural Việt':vi.startsWith('piper')?'Piper · Giọng Việt':'eSpeak NG · Cơ bản';
function Field({label,children}:{label:string;children:ReactNode}){return <label className="field"><span>{label}</span>{children}</label>;}
function SelectField({label,value,options,onChange}:{label:string;value:string;options:{value:string;label:string}[];onChange:(value:string)=>void}){
  return <Field label={label}><select value={value} onChange={event=>onChange(event.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>;
}
const opts=(values:readonly string[],names:readonly string[])=>values.map((value,i)=>({value,label:names[i]}));
type ImportWarningItem={code:string;message:string;scene?:number;field?:string;suggestion?:string};
type ImportResultData={story:Story;warnings:ImportWarningItem[];format:string;sourceFiles?:string[];assets?:{name:string;category:string;fileType:string;size:number;sha256:string}[];libraryAssets?:{id:string;name:string;category:string;duplicate:boolean}[]};
type LibraryAssetItem={id:string;name:string;category:string;fileType:string;size:number;hasAlpha:boolean;tags:string[];characterId?:string;source:string;license:string;commercialUse:string;sha256:string;width?:number;height?:number;durationSec?:number;createdAt:string};
type CharacterItem={id:string;name:string;basePerson:string;description:string;hair:string;clothing:string;palette:string[];bodyProportions:{height:number;width:number;head:number};voiceProfile:{profile:string;edgeVoice:string};mode:string;referenceAssetId?:string;frontAssetId?:string;sideAssetId?:string;spriteAssetId?:string;spriteCols:number;spriteRows:number;spriteFps:number;videoAssetId?:string;layers:Record<string,string>;expressions:Record<string,string>;poses:Record<string,string>;builtin:boolean};
const assetCategoryNames:Record<string,string>={character:'Nhân vật','character-expression':'Biểu cảm','character-pose':'Tư thế',background:'Ảnh nền',midground:'Trung cảnh',foreground:'Tiền cảnh',prop:'Đạo cụ',overlay:'Overlay',video:'Footage',voice:'Giọng',music:'Nhạc',sfx:'Hiệu ứng âm thanh',font:'Font chữ'};
const assetCategoryOptions=Object.entries(assetCategoryNames).map(([value,label])=>({value,label}));
const formatNames:Record<string,string>={json:'Story JSON',markdown:'Markdown',txt:'TXT',srt:'SRT',vtt:'VTT',docx:'DOCX',zip:'ZIP production package'};
const beatNames=['Hook','Thiết lập','Leo thang','Tiết lộ','Kết thúc'];
const shotNames=['Toàn cảnh mở đầu','Toàn cảnh','Trung cảnh','Cận cảnh','Đặc tả','Qua vai','Góc nhìn nhân vật','Chèn chi tiết','Phản ứng','Nghiêng mặt','Góc thấp','Góc cao','Khung nghiêng'];
const moveNames=['Giữ máy','Tiến vào','Lùi ra','Quét ngang','Lia dọc','Bám theo','Rung nhẹ','Đổi nét','Khung nghiêng','Mở chi tiết','Zoom chậm'];
const profileOptions=[{value:'tiktok-discovery',label:'TikTok Discovery (30–60s)'},{value:'tiktok-story',label:'TikTok Story (65–90s)'},{value:'creator-rewards',label:'Creator Rewards (65–120s)'},{value:'serialized',label:'Mystery nhiều tập (60–120s)'}];
function ToolkitPanel({run}:{run:Run}){
  const [items,setItems]=useState<{id:string;label:string;hint:string;text:string}[]>([]);
  useEffect(()=>{void api<{items:{id:string;label:string;hint:string;text:string}[]}>('/api/toolkit').then(r=>setItems(r.items)).catch(()=>{});},[]);
  if(!items.length)return null;
  return <section className="panel toolkit"><h2>Bộ công cụ viết kịch bản (AI ngoài)</h2>
    <p>Template sinh từ schema thật của Studio — copy sang AI Studio, ChatGPT… để viết kịch bản rồi nhập lại. Studio không gọi AI nào.</p>
    <div className="toolkit-grid">{items.map(item=><div key={item.id} className="toolkit-item"><div><h3>{item.label}</h3><small>{item.hint}</small></div>
      <button type="button" className="secondary" onClick={()=>void run(async()=>{await navigator.clipboard.writeText(item.text);},'Đã sao chép: '+item.label+'.')}>Sao chép</button></div>)}</div>
  </section>;
}
function ImportWizard({state,run,go,busy}:{state:Snapshot;run:Run;go:(p:Page)=>void;busy:boolean}){
  const [step,setStep]=useState(0);
  const [fileName,setFileName]=useState('');
  const [script,setScript]=useState('');
  const [fileBase64,setFileBase64]=useState('');
  const [formatSel,setFormatSel]=useState('auto');
  const [language,setLanguage]=useState(state.settings.language);
  const [genre,setGenre]=useState('Mystery');
  const [result,setResult]=useState<ImportResultData|null>(null);
  const [error,setError]=useState('');
  const [story,setStory]=useState<Story|null>(null);
  const [shot,setShot]=useState(0);
  const [checkMsg,setCheckMsg]=useState('');
  const [slots,setSlots]=useState<Record<string,{backgroundAsset:string;midgroundAsset:string;foregroundAsset:string;characterAssets:string;sfxAssets:string;notes:string}>>({});
  // Cấu hình hình ảnh 2.5D từng cảnh (Phase D): hệ số parallax, ghi đè ánh
  // sáng, kế thừa vị trí nhân vật. Để trống là dùng mặc định theo cảnh.
  type CineSlot={parallaxBackground:string;parallaxMidground:string;parallaxCharacter:string;parallaxForeground:string;lightingPreset:string;lightingIntensity:string;inherit:boolean;overrides:Record<string,{x:string;facing:string}>};
  const emptyCine=():CineSlot=>({parallaxBackground:'',parallaxMidground:'',parallaxCharacter:'',parallaxForeground:'',lightingPreset:'',lightingIntensity:'',inherit:false,overrides:{}});
  const [cine,setCine]=useState<Record<string,CineSlot>>({});
  const updateCine=(sceneId:string,change:Partial<CineSlot>)=>setCine(current=>({...current,[sceneId]:{...(current[sceneId]??emptyCine()),...change}}));
  const updateOverride=(sceneId:string,actorId:string,change:Partial<{x:string;facing:string}>)=>setCine(current=>{
    const prev=current[sceneId]??emptyCine();
    return {...current,[sceneId]:{...prev,overrides:{...prev.overrides,[actorId]:{...(prev.overrides[actorId]??{x:'',facing:''}),...change}}}};
  });
  const [profile,setProfile]=useState('tiktok-discovery');
  const [quality,setQuality]=useState('standard');
  // Hồ sơ TikTok + series (Phase G): tên series/mùa/số tập cho hồ sơ Mystery
  // nhiều tập; fps 60 chỉ dùng với chất lượng cao.
  const [seriesName,setSeriesName]=useState('');
  const [season,setSeason]=useState('1');
  const [episodeNumber,setEpisodeNumber]=useState('1');
  const [fps,setFps]=useState('30');
  type MetaPreview={titles:string[];caption:string;hashtags:string[];summary:string;aiDisclosure:string;rewardsNote?:string;profileCheck:{pass:boolean;warnings:string[]};plannedSeconds:number};
  const [metaPreview,setMetaPreview]=useState<MetaPreview|null>(null);
  // Nhịp phim + đạo diễn camera (Phase E): profile pacing áp cho cả phim;
  // touchedCamera ghi cảnh nào người dùng chọn góc máy tay — cảnh chưa chạm
  // thì đạo diễn tự chọn + sửa chuỗi lặp khi dựng.
  const [pacingProfile,setPacingProfile]=useState('fast-mystery');
  const [touchedCamera,setTouchedCamera]=useState<Record<string,boolean>>({});
  const [voice,setVoice]=useState('narrator');
  const [subtitleStyle,setSubtitleStyle]=useState('cinematic');
  const [savedId,setSavedId]=useState('');
  const [libraryAssets,setLibraryAssets]=useState<LibraryAssetItem[]>([]);
  const [characters,setCharacters]=useState<CharacterItem[]>([]);
  // Âm thanh + phụ đề (Phase F): volume từng track, ducking, nhạc import,
  // font phụ đề, vị trí phụ đề. SFX theo cảnh chọn ở bước 2 (âm tổng hợp)
  // và bước 3 (asset import); sửa tay theo cue nằm ở manifest/API.
  const [sfxCatalog,setSfxCatalog]=useState<{id:string;category:string;name:string;description:string;sound:string|null}[]>([]);
  const [narrationVolume,setNarrationVolume]=useState(1);
  const [dialogueVolume,setDialogueVolume]=useState(1);
  const [musicVolume,setMusicVolume]=useState(1);
  const [ambienceVolume,setAmbienceVolume]=useState(1);
  const [sfxVolume,setSfxVolume]=useState(1);
  const [duckingEnabled,setDuckingEnabled]=useState(true);
  const [duckingAmount,setDuckingAmount]=useState(0.74);
  const [musicAssetId,setMusicAssetId]=useState('');
  const [subtitleFontAssetId,setSubtitleFontAssetId]=useState('');
  const [subtitlePosition,setSubtitlePosition]=useState('bottom');
  useEffect(()=>{void api<LibraryAssetItem[]>('/api/library').then(setLibraryAssets).catch(()=>{});
    void api<CharacterItem[]>('/api/characters').then(setCharacters).catch(()=>{});
    void api<{items:{id:string;category:string;name:string;description:string;sound:string|null}[]}>('/api/sfx').then(r=>setSfxCatalog(r.items)).catch(()=>{});},[]);
  const characterName=(id?:string)=>characters.find(c=>c.id===id)?.name??id??'';
  const updateSlot=(sceneId:string,change:Partial<{backgroundAsset:string;midgroundAsset:string;foregroundAsset:string;characterAssets:string;sfxAssets:string;notes:string}>)=>setSlots(current=>{
    const prev=current[sceneId]??{backgroundAsset:'',midgroundAsset:'',foregroundAsset:'',characterAssets:'',sfxAssets:'',notes:''};
    return {...current,[sceneId]:{...prev,...change}};
  });
  const toggleCharacterAsset=(sceneId:string,assetId:string)=>{
    const current=slots[sceneId]?.characterAssets?.split(',').map(x=>x.trim()).filter(Boolean)??[];
    const next=current.includes(assetId)?current.filter(x=>x!==assetId):[...current,assetId];
    updateSlot(sceneId,{characterAssets:next.join(', ')});
  };
  const toggleSfxAsset=(sceneId:string,assetId:string)=>{
    const current=slots[sceneId]?.sfxAssets?.split(',').map(x=>x.trim()).filter(Boolean)??[];
    const next=current.includes(assetId)?current.filter(x=>x!==assetId):[...current,assetId];
    updateSlot(sceneId,{sfxAssets:next.join(', ')});
  };
  const toggleSceneSound=(sceneId:string,sound:string)=>{
    if(!story)return;
    const scene=story.scenes.find(s=>s.id===sceneId);
    if(!scene)return;
    const value=sound as Story['scenes'][number]['sounds'][number];
    const next=scene.sounds.includes(value)?scene.sounds.filter(s=>s!==value):[...scene.sounds,value].slice(0,5);
    setStory({...story,scenes:story.scenes.map(s=>s.id===sceneId?{...s,sounds:next}:s)});
  };
  const steps=['Chọn kịch bản','Kiểm tra phân tích','Sửa từng cảnh','Gán tài nguyên','Lưu dự án'];
  const pickFile=async(file:File)=>{
    setFileName(file.name);
    const lower=file.name.toLowerCase();
    if(lower.endsWith('.zip')||lower.endsWith('.docx')){
      const bytes=new Uint8Array(await file.arrayBuffer());
      let binary='';
      for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode.apply(null,Array.from(bytes.subarray(i,i+0x8000)));
      setFileBase64(btoa(binary));setScript('');
    }else{setScript(await file.text());setFileBase64('');}
  };
  const analyze=()=>run(async()=>{
    if(!script.trim()&&!fileBase64)throw Error('Hãy dán kịch bản hoặc chọn một file.');
    const data=await api<ImportResultData>('/api/import',{filename:fileName||undefined,format:formatSel==='auto'?undefined:formatSel,content:fileBase64||script,encoding:fileBase64?'base64':'text',language,genre});
    setResult(data);setStory(data.story);setError('');
    setSlots(Object.fromEntries(data.story.scenes.map(s=>[s.id,{backgroundAsset:'',midgroundAsset:'',foregroundAsset:'',characterAssets:'',sfxAssets:'',notes:''}])));
    setCine({});
    void api<LibraryAssetItem[]>('/api/library').then(setLibraryAssets).catch(()=>{});
    setStep(1);
  },'Đã phân tích kịch bản.');
  const updateScene=(change:Partial<Story['scenes'][number]>)=>setStory(current=>current?{...current,scenes:current.scenes.map((item,i)=>i===shot?{...item,...change}:item)}:current);
  const validateEdited=()=>{
    try{
      if(!story)throw Error('Chưa có kịch bản.');
      validateStory(story);
      setCheckMsg('Kịch bản hợp lệ: '+story.scenes.length+' cảnh, '+story.twists.length+' cú twist, '+story.scenes.reduce((n,s)=>n+s.dialogue.length,0)+' câu thoại.');
      setError('');
    }catch(e){setCheckMsg('');setError(e instanceof Error?e.message:String(e));}
  };
  const saveProject=()=>run(async()=>{
    if(!story)throw Error('Chưa có kịch bản.');
    validateStory(story);
    if(Number(fps)===60&&quality!=='high')throw Error('60fps chỉ dùng với chất lượng cao (high) — chọn chất lượng Cao hoặc để 30fps.');
    const numOrUndefined=(v:string)=>{const n=Number(v);return v.trim()===''||!Number.isFinite(n)?undefined:n;};
    const manifestScenes=story.scenes.map(s=>{
      const c=cine[s.id]??emptyCine();
      const parallax:{background?:number;midground?:number;character?:number;foreground?:number}={};
      const pb=numOrUndefined(c.parallaxBackground); if(pb!==undefined)parallax.background=pb;
      const pm=numOrUndefined(c.parallaxMidground); if(pm!==undefined)parallax.midground=pm;
      const pc=numOrUndefined(c.parallaxCharacter); if(pc!==undefined)parallax.character=pc;
      const pf=numOrUndefined(c.parallaxForeground); if(pf!==undefined)parallax.foreground=pf;
      const overrides:Record<string,{x?:number;facing?:'left'|'right'}>={};
      for(const [actorId,o] of Object.entries(c.overrides)){
        const entry:{x?:number;facing?:'left'|'right'}={};
        const ox=numOrUndefined(o.x); if(ox!==undefined)entry.x=ox;
        if(o.facing==='left'||o.facing==='right')entry.facing=o.facing;
        if(entry.x!==undefined||entry.facing)overrides[actorId]=entry;
      }
      return {sceneId:s.id,backgroundAsset:slots[s.id]?.backgroundAsset??'',midgroundAsset:slots[s.id]?.midgroundAsset??'',foregroundAsset:slots[s.id]?.foregroundAsset??'',overlayAssets:[],characterAssets:slots[s.id]?.characterAssets?slots[s.id].characterAssets.split(',').map(x=>x.trim()).filter(Boolean):[],notes:slots[s.id]?.notes??'',
        sfxAssets:slots[s.id]?.sfxAssets?slots[s.id].sfxAssets.split(',').map(x=>x.trim()).filter(Boolean):[],
        parallax,lighting:{preset:(c.lightingPreset||undefined) as 'night'|'day'|'neon'|'flicker'|'window'|'phone'|undefined,intensity:numOrUndefined(c.lightingIntensity)??1},
        continuity:{inherit:c.inherit,overrides},
        // Đạo diễn camera (Phase E): chỉ gửi cảnh người dùng chọn tay —
        // cảnh chưa chạm thì đạo diễn tự chọn + sửa chuỗi lặp khi dựng.
        camera:touchedCamera[s.id]?{shot:s.shot,move:s.move}:{}};
    });
    const usedIds=new Set(manifestScenes.flatMap(s=>[s.backgroundAsset,s.midgroundAsset,s.foregroundAsset,...s.characterAssets,...s.sfxAssets].filter(Boolean)));
    if(musicAssetId)usedIds.add(musicAssetId);
    if(subtitleFontAssetId)usedIds.add(subtitleFontAssetId);
    const assets=libraryAssets.filter(a=>usedIds.has(a.id)).map(a=>({id:a.id,name:a.name,category:a.category,fileType:a.fileType,size:a.size,sha256:a.sha256,source:a.source,license:a.license,commercialUse:a.commercialUse,characterId:a.characterId,tags:a.tags,width:a.width,height:a.height,durationSec:a.durationSec,hasAlpha:a.hasAlpha}));
    const saved=await api<{id:string}>('/api/projects',{story,profile,quality,targetSeconds:45,voice,subtitleStyle,language,scenes:manifestScenes,pacing:{profile:pacingProfile},assets,
      audio:{narrationVolume,dialogueVolume,musicVolume,ambienceVolume,sfxVolume,ducking:{enabled:duckingEnabled,amount:duckingAmount},musicAssetId},
      subtitles:{preset:subtitleStyle,fontAssetId:subtitleFontAssetId,position:subtitlePosition},
      series:{name:seriesName.trim(),season:Number(season)||1,episode:Number(episodeNumber)||1},fps:Number(fps)});
    setSavedId(saved.id);
  },'Đã lưu production project (manifest v1).');
  const previewMetadata=()=>run(async()=>{
    if(!story)throw Error('Chưa có kịch bản.');
    const data=await api<MetaPreview>('/api/metadata',{story,profile,seriesName:seriesName.trim()||undefined,episodeNumber:Number(episodeNumber)||1});
    setMetaPreview(data);
  },'Đã sinh caption + hashtag từ kịch bản.');
  const produce=()=>run(async()=>{
    if(!story)throw Error('Chưa có kịch bản.');
    if(savedId){
      // Sản xuất từ project đã lưu — Studio đọc story + manifest gán asset và nối asset thật vào render.
      await api('/api/jobs',{mode:'import',language:story.language,genre:story.genre,style:story.style,seconds:45,script:'',preview:quality==='preview',voice,subtitleStyle,projectId:savedId});
    }else{
      await api('/api/jobs',{mode:'import',language:story.language,genre:story.genre,style:story.style,seconds:45,script:JSON.stringify(story),preview:quality==='preview',voice,subtitleStyle});
    }
    go('queue');
  },'Đã thêm phim vào hàng đợi.');
  const chars=story?[...new Set(story.scenes.flatMap(s=>[...s.actors.map(a=>a.id),...s.dialogue.map(d=>d.speaker)]))]:[];
  const places=story?[...new Set(story.scenes.map(s=>s.location))]:[];
  return <div className="panel wizard">
    <div className="wizard-steps">{steps.map((label,i)=><button type="button" key={label} className={i===step?'current':i<step?'done':''} disabled={!story&&i>0} onClick={()=>setStep(i)}><b>{i+1}</b><span>{label}</span></button>)}</div>
    {error&&<p className="job-error">{error}</p>}
    {step===0&&<><div className="input-grid">
      <SelectField label="Định dạng" value={formatSel} onChange={setFormatSel} options={[{value:'auto',label:'Tự nhận dạng'},...Object.entries(formatNames).map(([value,label])=>({value,label}))]}/>
      <SelectField label="Ngôn ngữ" value={language} onChange={value=>setLanguage(value as 'vi'|'en')} options={opts(['vi','en'],['Tiếng Việt','English'])}/>
      <SelectField label="Thể loại" value={genre} onChange={setGenre} options={opts(themes,genreNames)}/>
    </div>
    <Field label="Kịch bản (dán văn bản, Markdown, SRT/VTT hoặc JSON)"><textarea rows={9} value={script} onChange={event=>{setScript(event.target.value);setFileBase64('');setFileName('');}} placeholder={'Dán kịch bản vào đây, hoặc chọn file bên dưới.'}/></Field>
    <Field label="Hoặc chọn file (.json, .md, .txt, .srt, .vtt, .docx, .zip)"><input type="file" accept=".json,.md,.markdown,.txt,.srt,.vtt,.docx,.zip" onChange={event=>{const f=event.target.files?.[0];if(f)void pickFile(f);}}/></Field>
    {fileName&&<p>Đã chọn: <b>{fileName}</b>{fileBase64?' (file nhị phân, sẽ gửi lên Studio để giải nén an toàn)':''}</p>}
    <p>ZIP production package: Studio chỉ nhận kịch bản + asset ảnh/âm thanh/video, chặn file thực thi và đường dẫn độc hại. DOCX chỉ đọc đoạn văn trong thân bài.</p>
    <button type="button" className="primary produce" disabled={busy} onClick={analyze}><Icon name="spark"/> Nhận dạng & phân tích <Icon name="arrow" size={17}/></button></>}
    {step===1&&result&&story&&<><div className="summary-grid">
      <div><strong>{formatNames[result.format]??result.format}</strong><small>Định dạng nhận dạng</small></div>
      <div><strong>{story.scenes.length} cảnh</strong><small>{story.scenes.reduce((n,s)=>n+s.seconds,0).toFixed(1)} giây (theo kịch bản)</small></div>
      <div><strong>{chars.length} nhân vật</strong><small>{chars.map(c=>castLibrary[c]?.name??c).join(', ')||'—'}</small></div>
      <div><strong>{places.length} bối cảnh</strong><small>{places.map(p=>locationsLibrary[p]?.name??p).join(', ')}</small></div>
      <div><strong>{story.scenes.reduce((n,s)=>n+s.dialogue.length,0)} câu thoại</strong><small>{story.scenes.reduce((n,s)=>n+s.props.length,0)} đạo cụ</small></div>
      <div><strong>{story.twists.length} cú twist</strong><small>{story.title}</small></div>
    </div>
    {result.sourceFiles&&result.sourceFiles.length>0&&<p>File trong gói: {result.sourceFiles.join(', ')}</p>}
    {result.assets&&result.assets.length>0&&<><h3>Asset trong gói ({result.assets.length})</h3><ul>{result.assets.map(a=><li key={a.name}>{a.name} · {a.category} · {(a.size/1024).toFixed(1)} KB</li>)}</ul>
    {result.libraryAssets&&result.libraryAssets.length>0?<p>Đã lưu {result.libraryAssets.length} asset vào Thư viện tài nguyên — gán cho từng cảnh ở bước 3.</p>:<p>Asset trong gói chưa lưu được vào Thư viện — xem cảnh báo bên trên.</p>}</>}
    {result.warnings.length?<><h3>Cảnh báo ({result.warnings.length})</h3><ul className="warning-list">{result.warnings.map((w,i)=><li key={i}><b>{w.message}</b>{w.suggestion&&<small> Gợi ý: {w.suggestion}</small>}</li>)}</ul></>:<p>Không có cảnh báo nào — mọi trường đều hợp lệ, không có nội dung nào bị bỏ qua.</p>}
    <div className="review-actions"><button type="button" className="secondary" onClick={()=>setStep(0)}>Quay lại</button><button type="button" className="primary" onClick={()=>setStep(2)}>Sửa từng cảnh <Icon name="arrow" size={16}/></button></div></>}
    {step===2&&story&&<><div className="scene-picker">{story.scenes.map((item,i)=><button type="button" key={item.id} className={i===shot?'selected':''} onClick={()=>setShot(i)}>{i+1} · {locationsLibrary[item.location].name}</button>)}</div>
      <Field label="Lời kể"><textarea rows={4} value={story.scenes[shot].narration} onChange={event=>updateScene({narration:event.target.value})}/></Field>
      {story.scenes[shot].dialogue.map((line,i)=><Field key={i} label={'Thoại · '+(castLibrary[line.speaker]?.name??line.speaker)}><textarea value={line.text} onChange={event=>updateScene({dialogue:story.scenes[shot].dialogue.map((item,j)=>j===i?{...item,text:event.target.value}:item)})}/></Field>)}
      <Field label="Phụ đề riêng cho cảnh (để trống = dùng lời kể + thoại)"><textarea rows={2} value={story.scenes[shot].subtitle??''} onChange={event=>updateScene({subtitle:event.target.value.trim()?event.target.value:undefined})} placeholder="vd: Tin nhắn lúc nửa đêm."/></Field>
      <div><span>Hiệu ứng âm thanh — âm tổng hợp của Studio (tối đa 5/cảnh)</span>{sfxCatalog.length?<div className="check-grid">{sfxCatalog.filter((e):e is typeof e&{sound:string}=>Boolean(e.sound)).map(e=><label key={e.id} className="checkline"><input type="checkbox" checked={story.scenes[shot].sounds.includes(e.sound as Story['scenes'][number]['sounds'][number])} onChange={()=>toggleSceneSound(story.scenes[shot].id,e.sound)}/>{e.name} <small>({e.category} — {e.description})</small></label>)}</div>:<p>Đang tải danh mục hiệu ứng…</p>}</div>
      <div className="input-grid">
        <SelectField label="Bối cảnh" value={story.scenes[shot].location} options={Object.entries(locationsLibrary).map(([value,item])=>({value,label:item.name}))} onChange={value=>updateScene({location:value as Story['scenes'][number]['location']})}/>
        <SelectField label="Góc máy" value={story.scenes[shot].shot} options={opts(shots,shotNames)} onChange={value=>{setTouchedCamera(c=>({...c,[story.scenes[shot].id]:true}));updateScene({shot:value as Story['scenes'][number]['shot']})}}/>
        <SelectField label="Chuyển động máy" value={story.scenes[shot].move} options={opts(moves,moveNames)} onChange={value=>{setTouchedCamera(c=>({...c,[story.scenes[shot].id]:true}));updateScene({move:value as Story['scenes'][number]['move']})}}/>
        {(()=>{const s=story.scenes[shot];const sug=suggestShot(s,{index:shot,isTwistScene:story.twists.some(t=>t.scene===s.id),isClueScene:story.twists.some(t=>t.clueScenes.includes(s.id))});
          return <p>{touchedCamera[s.id]?'Đã chọn góc máy tay — đạo diễn sẽ giữ nguyên lựa chọn này khi dựng.':'Đạo diễn gợi ý: '+DIRECTOR_SHOT_NAMES[sug.shot]+' · '+DIRECTOR_MOVE_NAMES[sug.move]+' — '+sug.reason}</p>;})()}
        <SelectField label="Nhịp truyện" value={story.scenes[shot].beat} options={opts(['hook','setup','escalation','reveal','ending'],beatNames)} onChange={value=>updateScene({beat:value as Story['scenes'][number]['beat']})}/>
        <Field label="Thời lượng (giây, 1,5–18)"><input type="number" min={1.5} max={18} step={0.5} value={story.scenes[shot].seconds} onChange={event=>updateScene({seconds:Number(event.target.value)})}/></Field>
      </div>
      {checkMsg&&<p>{checkMsg}</p>}
      <div className="review-actions"><button type="button" className="secondary" onClick={()=>setStep(1)}>Quay lại</button><button type="button" className="secondary" onClick={validateEdited}>Kiểm tra lại kịch bản</button><button type="button" className="primary" onClick={()=>setStep(3)}>Gán tài nguyên <Icon name="arrow" size={16}/></button></div></>}
    {step===3&&story&&<><p>Chọn asset thật từ Thư viện — nền per-scene thay nền chung cả tập, nhân vật theo chế độ trong Character Bible (PNG cắt nền, nhiều lớp, sprite, footage). Asset chưa có trong Thư viện thì nhập ở trang Thư viện trước.</p>
      {story.scenes.map((scene,i)=>{
        const picked=slots[scene.id]?.characterAssets?.split(',').map(x=>x.trim()).filter(Boolean)??[];
        const charAssets=libraryAssets.filter(a=>['character','character-expression','character-pose'].includes(a.category));
        return <div key={scene.id} className="slot-row">
        <h3>Cảnh {i+1} · {locationsLibrary[scene.location].name}</h3>
        <div className="input-grid">
          <SelectField label="Ảnh nền cảnh này" value={slots[scene.id]?.backgroundAsset??''} options={[{value:'',label:'Không dùng — nền vẽ mặc định'},...libraryAssets.filter(a=>a.category==='background').map(a=>({value:a.id,label:a.name}))]} onChange={value=>updateSlot(scene.id,{backgroundAsset:value})}/>
          <SelectField label="Trung cảnh (lớp giữa)" value={slots[scene.id]?.midgroundAsset??''} options={[{value:'',label:'Không dùng'},...libraryAssets.filter(a=>a.category==='midground').map(a=>({value:a.id,label:a.name}))]} onChange={value=>updateSlot(scene.id,{midgroundAsset:value})}/>
          <SelectField label="Tiền cảnh (lớp trước)" value={slots[scene.id]?.foregroundAsset??''} options={[{value:'',label:'Không dùng'},...libraryAssets.filter(a=>a.category==='foreground').map(a=>({value:a.id,label:a.name}))]} onChange={value=>updateSlot(scene.id,{foregroundAsset:value})}/>
        </div>
        <div><span>Nhân vật trong cảnh</span>{charAssets.length?<div className="check-grid">{charAssets.map(a=><label key={a.id} className="checkline"><input type="checkbox" checked={picked.includes(a.id)} onChange={()=>toggleCharacterAsset(scene.id,a.id)}/>{a.name}{a.characterId?` · ${characterName(a.characterId)}`:''} <small>({assetCategoryNames[a.category]})</small></label>)}</div>:<p>Chưa có asset nhân vật nào trong Thư viện.</p>}</div>
        <div><span>Hiệu ứng âm thanh import (phát ở đầu cảnh, WAV/MP3/M4A/OGG)</span>{(()=>{const sfxPicked=slots[scene.id]?.sfxAssets?.split(',').map(x=>x.trim()).filter(Boolean)??[];
          const sfxAssets=libraryAssets.filter(a=>a.category==='sfx');
          return sfxAssets.length?<div className="check-grid">{sfxAssets.map(a=><label key={a.id} className="checkline"><input type="checkbox" checked={sfxPicked.includes(a.id)} onChange={()=>toggleSfxAsset(scene.id,a.id)}/>{a.name} <small>({a.fileType}{a.durationSec?` · ${a.durationSec.toFixed(1)}s`:''}{a.license?` · ${a.license}`:''})</small></label>)}</div>:<p>Chưa có asset hiệu ứng nào trong Thư viện — nhập file âm thanh ở trang Thư viện, danh mục “Hiệu ứng âm thanh”.</p>;})()}</div>
        <Field label="Ghi chú cảnh"><input value={slots[scene.id]?.notes??''} maxLength={200} placeholder="vd: cần ảnh nền trường học buổi tối" onChange={event=>updateSlot(scene.id,{notes:event.target.value})}/></Field>
        <h4>Hình ảnh 2.5D — parallax & ánh sáng (để trống là mặc định)</h4>
        <div className="input-grid">
          <Field label="Parallax nền (mặc định 0,15)"><input type="number" min={0} max={2} step={0.05} placeholder="0,15" value={cine[scene.id]?.parallaxBackground??''} onChange={event=>updateCine(scene.id,{parallaxBackground:event.target.value})}/></Field>
          <Field label="Parallax trung cảnh (0,4)"><input type="number" min={0} max={2} step={0.05} placeholder="0,4" value={cine[scene.id]?.parallaxMidground??''} onChange={event=>updateCine(scene.id,{parallaxMidground:event.target.value})}/></Field>
          <Field label="Parallax nhân vật (0,8)"><input type="number" min={0} max={2} step={0.05} placeholder="0,8" value={cine[scene.id]?.parallaxCharacter??''} onChange={event=>updateCine(scene.id,{parallaxCharacter:event.target.value})}/></Field>
          <Field label="Parallax tiền cảnh (1,1)"><input type="number" min={0} max={2} step={0.05} placeholder="1,1" value={cine[scene.id]?.parallaxForeground??''} onChange={event=>updateCine(scene.id,{parallaxForeground:event.target.value})}/></Field>
          <SelectField label="Ánh sáng (mặc định theo cảnh)" value={cine[scene.id]?.lightingPreset??''} options={[{value:'',label:'Tự động theo cảnh'},...opts(['night','day','neon','flicker','window','phone'],['Đêm','Ngày','Neon','Nhấp nháy','Cửa sổ','Điện thoại'])]} onChange={value=>updateCine(scene.id,{lightingPreset:value})}/>
          <Field label="Cường độ sáng (0–1,5)"><input type="number" min={0} max={1.5} step={0.1} placeholder="1" value={cine[scene.id]?.lightingIntensity??''} onChange={event=>updateCine(scene.id,{lightingIntensity:event.target.value})}/></Field>
        </div>
        <label className="checkline"><input type="checkbox" checked={cine[scene.id]?.inherit??false} onChange={event=>updateCine(scene.id,{inherit:event.target.checked})}/> Kế thừa vị trí + hướng mặt nhân vật từ cảnh trước (chỉ khi cùng bối cảnh)</label>
        {(cine[scene.id]?.inherit)&&scene.actors.map(a=><div key={a.id} className="input-grid">
          <span>{castLibrary[a.id]?.name??a.id} — ghi đè (để trống là kế thừa)</span>
          <Field label="Vị trí X (65–475)"><input type="number" min={65} max={475} placeholder="kế thừa" value={cine[scene.id]?.overrides[a.id]?.x??''} onChange={event=>updateOverride(scene.id,a.id,{x:event.target.value})}/></Field>
          <SelectField label="Hướng mặt" value={cine[scene.id]?.overrides[a.id]?.facing??''} options={[{value:'',label:'Kế thừa'},{value:'left',label:'Quay trái'},{value:'right',label:'Quay phải'}]} onChange={value=>updateOverride(scene.id,a.id,{facing:value})}/>
        </div>)}
      </div>;})}
      <div className="review-actions"><button type="button" className="secondary" onClick={()=>setStep(2)}>Quay lại</button><button type="button" className="primary" onClick={()=>setStep(4)}>Lưu dự án <Icon name="arrow" size={16}/></button></div></>}
    {step===4&&story&&<><div className="input-grid">
      <SelectField label="Hồ sơ TikTok" value={profile} onChange={setProfile} options={profileOptions}/>
      <SelectField label="Chất lượng" value={quality} onChange={setQuality} options={[{value:'preview',label:'Xem trước (540 × 960)'},{value:'standard',label:'Chuẩn (1080 × 1920)'},{value:'high',label:'Cao (1080 × 1920, 60fps khi cần)'}]}/>
      <SelectField label="Nhịp phim (pacing)" value={pacingProfile} onChange={setPacingProfile} options={pacingProfiles.map(id=>({value:id,label:PACING_PARAMS[id].name}))}/>
      <SelectField label="Giọng kể" value={voice} onChange={setVoice} options={opts(profiles,voiceNames)}/>
      <SelectField label="Kiểu phụ đề" value={subtitleStyle} onChange={setSubtitleStyle} options={opts(subtitleStyles,subtitleNames)}/>
      <SelectField label="Font phụ đề" value={subtitleFontAssetId} onChange={setSubtitleFontAssetId} options={[{value:'',label:'Arial (mặc định)'},...libraryAssets.filter(a=>a.category==='font').map(a=>({value:a.id,label:a.name}))]}/>
      <SelectField label="Vị trí phụ đề" value={subtitlePosition} onChange={setSubtitlePosition} options={[{value:'bottom',label:'Dưới cùng (mặc định)'},{value:'top',label:'Trên cùng'}]}/>
    </div>
    <h3>Series nhiều tập + xuất phim (Phase G)</h3>
    <div className="input-grid">
      <Field label="Tên series (để trống nếu phim lẻ)"><input value={seriesName} maxLength={90} placeholder="vd: Tin Nhắn Từ Ngày Mai" onChange={event=>setSeriesName(event.target.value)}/></Field>
      <Field label="Mùa"><input type="number" min={1} max={99} value={season} onChange={event=>setSeason(event.target.value)}/></Field>
      <Field label="Số tập"><input type="number" min={1} max={999} value={episodeNumber} onChange={event=>setEpisodeNumber(event.target.value)}/></Field>
      <SelectField label="Khung hình/giây" value={fps} onChange={setFps} options={[{value:'30',label:'30fps (mặc định)'},{value:'60',label:'60fps (chỉ với chất lượng Cao)'}]}/>
    </div>
    <p>60fps tốn gấp đôi thời gian dựng — chỉ nên bật cho bản final chất lượng cao. Hồ sơ Creator Rewards chỉ chuẩn bị video có đặc điểm có thể phù hợp — Studio không cam kết video hay tài khoản đủ điều kiện.</p>
    <h3>Caption + hashtag TikTok (sinh từ kịch bản, sửa tay khi đăng)</h3>
    <div className="review-actions"><button type="button" className="secondary" disabled={busy} onClick={previewMetadata}>Xem trước caption + hashtag</button></div>
    {metaPreview&&<><p><b>Tiêu đề gợi ý:</b></p><ol>{metaPreview.titles.map(t=><li key={t}>{t}</li>)}</ol>
      <p style={{whiteSpace:'pre-wrap'}}>{metaPreview.caption}</p>
      <p>{metaPreview.hashtags.join(' ')}</p>
      <p>{metaPreview.summary}</p>
      <p>{metaPreview.aiDisclosure}</p>
      {metaPreview.rewardsNote&&<p>{metaPreview.rewardsNote}</p>}
      {metaPreview.profileCheck.warnings.length?<><h4>Cảnh báo hồ sơ ({metaPreview.profileCheck.warnings.length})</h4><ul className="warning-list">{metaPreview.profileCheck.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul></>:<p>Đạt yêu cầu hồ sơ đã chọn (thời lượng theo kịch bản {metaPreview.plannedSeconds}s).</p>}
    </>}
    <h3>Âm thanh — volume từng track (0–1,5)</h3>
    <div className="input-grid">
      <Field label={'Lời kể · '+narrationVolume.toFixed(2)}><input type="range" min={0} max={1.5} step={0.05} value={narrationVolume} onChange={event=>setNarrationVolume(Number(event.target.value))}/></Field>
      <Field label={'Thoại nhân vật · '+dialogueVolume.toFixed(2)}><input type="range" min={0} max={1.5} step={0.05} value={dialogueVolume} onChange={event=>setDialogueVolume(Number(event.target.value))}/></Field>
      <Field label={'Nhạc nền · '+musicVolume.toFixed(2)}><input type="range" min={0} max={1.5} step={0.05} value={musicVolume} onChange={event=>setMusicVolume(Number(event.target.value))}/></Field>
      <Field label={'Âm thanh môi trường · '+ambienceVolume.toFixed(2)}><input type="range" min={0} max={1.5} step={0.05} value={ambienceVolume} onChange={event=>setAmbienceVolume(Number(event.target.value))}/></Field>
      <Field label={'Hiệu ứng · '+sfxVolume.toFixed(2)}><input type="range" min={0} max={1.5} step={0.05} value={sfxVolume} onChange={event=>setSfxVolume(Number(event.target.value))}/></Field>
    </div>
    <div className="input-grid">
      <label className="checkline"><input type="checkbox" checked={duckingEnabled} onChange={event=>setDuckingEnabled(event.target.checked)}/> Nhạc tự giảm khi có lời thoại (ducking)</label>
      <Field label={'Mức giảm nhạc khi có thoại · '+Math.round(duckingAmount*100)+'%'}><input type="range" min={0} max={0.95} step={0.05} value={duckingAmount} disabled={!duckingEnabled} onChange={event=>setDuckingAmount(Number(event.target.value))}/></Field>
      <SelectField label="Nhạc nền import (loop cả phim)" value={musicAssetId} onChange={setMusicAssetId} options={[{value:'',label:'Nhạc tổng hợp của Studio'},...libraryAssets.filter(a=>a.category==='music').map(a=>({value:a.id,label:a.name+(a.license?` · ${a.license}`:'')}))]}/>
    </div>
    <p>Giọng thoại từng nhân vật lấy từ hồ sơ giọng trong Character Bible (giọng Edge riêng) — nhân vật chưa có hồ sơ thì dùng giọng theo kịch bản. Phụ đề sửa tay theo từng cue nằm trong manifest (API) — wizard cho sửa text phụ đề theo cảnh ở bước 2.</p>
    <p>{PACING_PARAMS[pacingProfile as keyof typeof PACING_PARAMS].description} Lời thoại dài hơn kế hoạch thì cảnh kéo dài theo WAV thật, không cắt lời để ép độ dài.</p>
    <p>Manifest v1 lưu riêng khỏi story: hồ sơ render + gán asset theo cảnh + hash của story. Story vẫn nằm trong story.json, không trộn chung.</p>
    {savedId&&<p>Đã lưu project <b>{savedId}</b> — manifest version 1, story hash khớp với kịch bản hiện tại.</p>}
    <div className="review-actions"><button type="button" className="secondary" onClick={()=>setStep(3)}>Quay lại</button>
      <button type="button" className="secondary" disabled={busy} onClick={saveProject}>Lưu production project</button>
      <button type="button" className="primary" disabled={busy||!savedId} onClick={produce}><Icon name="spark"/> Bắt đầu sản xuất <Icon name="arrow" size={17}/></button></div>
    {!savedId&&<p>Hãy bấm “Lưu production project” trước, rồi mới bắt đầu sản xuất.</p>}</>}
  </div>;
}
function Create({state,run,go,busy,wizardDefault}:{state:Snapshot;run:Run;go:(p:Page)=>void;busy:boolean;wizardDefault?:boolean}){
  const [language,setLanguage]=useState(state.settings.language);
  const [topic,setTopic]=useState('random');const [style,setStyle]=useState('cinematic');
  const [seconds,setSeconds]=useState('45');
  const [script,setScript]=useState('');
  const [preview,setPreview]=useState(false);const [voice,setVoice]=useState('narrator');const [subtitleStyle,setSubtitle]=useState('cinematic');
  const [sceneId,setSceneId]=useState('');const [wav,setWav]=useState<File>();
  const [audioImports,setAudioImports]=useState<Record<string,string>>({});
  const [background,setBackground]=useState<File>();
  const [wizard,setWizard]=useState(wizardDefault??false);
  useEffect(()=>{setWizard(wizardDefault??false);},[wizardDefault]);
  async function uploadBackground(file:File){
    const mime=file.name.toLowerCase().endsWith('.svg')?'image/svg+xml':'image/png';
    const upload=await fetch('/api/background',{method:'POST',headers:{'Content-Type':mime},body:file});
    const result=await upload.json();
    if(!upload.ok)throw Error(result.error);
    return result.id as string;
  }
  const renderMissing=!state.health.renderer.ready;
  function submit(event:FormEvent){
    event.preventDefault();
    void run(async()=>{
      const useGenre=topic==='random'?themes[Math.floor(Math.random()*themes.length)]:topic;
      await api('/api/jobs',{mode:'import',language,genre:useGenre,style,seconds:Number(seconds),script,preview,voice,subtitleStyle,background:background?await uploadBackground(background):undefined,audioImports});
      go('queue');
    },'Đã thêm phim vào hàng đợi.');
  }
  const readAudio=()=>run(async()=>{
    if(!wav||!/^[a-z0-9-]{1,25}$/.test(sceneId))throw Error('Chọn tệp WAV và điền mã cảnh, ví dụ scene-1.');
    const response=await fetch('/api/audio',{method:'POST',headers:{'Content-Type':'audio/wav'},body:wav});
    const result=await response.json();
    if(!response.ok)throw Error(result.error);
    setAudioImports(current=>({...current,[sceneId]:result.id}));setWav(undefined);setSceneId('');
  },'Đã gắn giọng thu vào cảnh.');
  return <>
    <div className="heading"><div><h1>Tạo phim mới</h1><p>Dán kịch bản của bạn (viết tay hoặc nhờ AI ngoài viết rồi dán vào). Studio dựng cảnh, lồng tiếng và xuất video.</p></div>
      <button className="secondary header-action" onClick={()=>setWizard(value=>!value)}>{wizard?'Về nhập nhanh':'Mở trình nhập kịch bản'}</button></div>
    {wizard?<ImportWizard state={state} run={run} go={go} busy={busy}/>:<div className="create-layout">
      <form className="panel make" onSubmit={submit}>
        {renderMissing&&<div className="callout"><Icon name="warning"/><span>Bộ dựng cần Chrome hoặc Edge và cài đặt Studio đầy đủ.</span></div>}
        <div className="input-grid">
          <SelectField label="Chủ đề" value={topic} onChange={setTopic} options={[{value:'random',label:'Ngẫu nhiên'},...opts(themes,genreNames)]}/>
          <SelectField label="Ngôn ngữ" value={language} onChange={value=>setLanguage(value as 'vi'|'en')} options={opts(['vi','en'],['Tiếng Việt','English'])}/>
          <SelectField label="Thời lượng mục tiêu" value={seconds} onChange={setSeconds} options={opts(['30','45','60'],['30 giây','45 giây','60 giây'])}/>
          <SelectField label="Phong cách hình ảnh" value={style} onChange={setStyle} options={opts(styles,styleNames)}/>
        </div>
        <div className="script-field"><Field label="Kịch bản, lời thoại hoặc JSON"><textarea rows={9} required value={script} onChange={event=>setScript(event.target.value)} placeholder={'Tiêu đề: ...\n\nViết mỗi cảnh trong một đoạn riêng. Thêm dòng trắng giữa các cảnh.'}/></Field>
          <button type="button" className="link-btn" onClick={()=>void run(async()=>navigator.clipboard.writeText((await api<{template:string}>('/api/prompt')).template),'Đã sao chép prompt tạo kịch bản JSON.')}>Sao chép prompt mẫu <Icon name="arrow" size={16}/></button></div>
        <details className="advanced"><summary>Cài đặt nâng cao</summary><div className="input-grid">
          <SelectField label="Kiểu phụ đề" value={subtitleStyle} onChange={setSubtitle} options={opts(subtitleStyles,subtitleNames)}/>
          <SelectField label="Giọng kể" value={voice} onChange={setVoice} options={opts(profiles,voiceNames)}/>
        </div><label className="checkline"><input type="checkbox" checked={preview} onChange={event=>setPreview(event.target.checked)}/> Dựng bản xem trước 540 × 960</label>
        <div className="audio-import"><Field label="Ảnh nền của bạn (không bắt buộc)"><input type="file" accept=".png,.svg,image/png,image/svg+xml" onChange={event=>setBackground(event.target.files?.[0])}/></Field><p>Studio dùng ảnh nền đã chọn cho các cảnh. Dùng PNG hoặc SVG tĩnh mà bạn có quyền sử dụng, tối đa 768 KB.</p></div>
        <div className="audio-import"><h3>Giọng thu sẵn theo cảnh</h3><p>Nhập WAV PCM 16-bit mà bạn có quyền sử dụng. Kịch bản văn bản dùng mã scene-1, scene-2…</p>
          <div className="input-grid"><Field label="Mã cảnh"><input value={sceneId} onChange={event=>setSceneId(event.target.value)} placeholder="scene-1"/></Field>
            <Field label="Tệp WAV"><input type="file" accept=".wav,audio/wav" onChange={event=>setWav(event.target.files?.[0])}/></Field></div>
          <button className="secondary" type="button" disabled={!wav||busy} onClick={()=>void readAudio()}>Gắn WAV</button>
          {Object.keys(audioImports).map(key=><button type="button" className="secondary" key={key} onClick={()=>setAudioImports(current=>Object.fromEntries(Object.entries(current).filter(([id])=>id!==key)))} title="Bỏ WAV">{key} ×</button>)}</div>
        </details>
        <button type="submit" className="primary produce" disabled={renderMissing||busy}><Icon name="spark"/> Bắt đầu sản xuất <Icon name="arrow" size={17}/></button>
      </form>
      <aside className="panel make-side"><div className="side-icon"><Icon name="film" size={26}/></div><h2>Phim dọc 9:16</h2><p>{preview?'540 × 960':'1080 × 1920'} · 30 hình/giây</p><hr/><h3>Tệp nhận được</h3><ul><li>Video MP4 có lồng tiếng và phụ đề</li><li>Thumbnail và phụ đề SRT</li><li>Kịch bản và danh sách cảnh</li><li>Báo cáo kiểm tra video</li></ul><div className="disk-info"><Icon name="disk" size={17}/><span title={state.settings.outputDir}>{state.settings.outputDir}</span></div></aside>
    </div>}
    <ToolkitPanel run={run}/>
  </>;
}
function Queue({state,busy,run,open}:{state:Snapshot;busy:boolean;run:Run;open:(e:Episode)=>void}){
  const dispatch=(e:Episode,action:string)=>run(()=>api('/api/jobs/'+e.id+'/action',{action}));
  return <>
    <div className="heading"><div><h1>Hàng đợi</h1><p>Studio dựng từng phim và lưu tiến độ giữa các công đoạn.</p></div>
      <button className="secondary" disabled={busy} onClick={()=>void run(()=>api('/api/pause',{paused:!state.paused}),state.paused?'Đã tiếp tục hàng đợi.':'Hàng đợi sẽ dừng ở checkpoint kế tiếp.')}><Icon name={state.paused?'play':'pause'}/> {state.paused?'Tiếp tục':'Tạm dừng'}</button></div>
    {!state.jobs.length?<Empty>Chưa có phim trong hàng đợi.</Empty>:<div className="jobs">
      {[...state.jobs].reverse().map(e=><article className="panel job" key={e.id}>
        <div className="job-main"><div><p className="film-meta">{e.episodeId}</p><h2>{e.title??'Đang tạo tập phim'}</h2></div><Badge status={e.status}/></div>
        {e.status==='rendering'&&typeof e.progress==='number'&&<div className="job-progress"><progress value={e.progress} max="100"/><small>{e.progress}%</small></div>}
        {e.error&&<p className="job-error">{e.error}</p>}
        <div className="job-actions">
          {(active(e.status)||['queued','paused'].includes(e.status))&&<button className="secondary" onClick={()=>void dispatch(e,'cancel')} disabled={busy}>Hủy</button>}
          {['failed','skipped','canceled'].includes(e.status)&&<button className="secondary" onClick={()=>void dispatch(e,'retry')} disabled={busy}>Thử lại công đoạn</button>}
          {e.status==='failed'&&<button className="secondary" onClick={()=>void dispatch(e,'skip')} disabled={busy}>Bỏ qua</button>}
          {e.status==='completed'&&<button className="primary" onClick={()=>open(e)}><Icon name="play" size={16}/> Xem phim</button>}
          <details><summary>Nhật ký</summary>{e.logs?.slice().reverse().map((log,i)=><p key={i}><small>{new Date(log.time).toLocaleTimeString('vi-VN')}</small> {log.text}</p>)}</details>
        </div>
      </article>)}
    </div>}
  </>;
}
function AssetSelect({label,value,options,onChange}:{label:string;value:string;options:{value:string;label:string}[];onChange:(value:string)=>void}){
  return <SelectField label={label} value={value} options={[{value:'',label:'— Không chọn —'},...options]} onChange={onChange}/>;
}
function Library({run,go,busy}:{run:Run;go:(p:Page)=>void;busy:boolean}){
  const [tab,setTab]=useState<'assets'|'characters'|'samples'>('assets');
  const [assets,setAssets]=useState<LibraryAssetItem[]>([]);
  const [characters,setCharacters]=useState<CharacterItem[]>([]);
  const [filterCat,setFilterCat]=useState('');
  const [filterText,setFilterText]=useState('');
  const [selected,setSelected]=useState<LibraryAssetItem|null>(null);
  const [confirmDelete,setConfirmDelete]=useState('');
  const [uploadFile,setUploadFile]=useState<File>();
  const [uploadCat,setUploadCat]=useState('background');
  const [uploadTags,setUploadTags]=useState('');
  const [uploadLicense,setUploadLicense]=useState('');
  const [uploadCommercial,setUploadCommercial]=useState('unknown');
  const [uploadChar,setUploadChar]=useState('');
  const refreshAssets=async()=>setAssets(await api<LibraryAssetItem[]>('/api/library'));
  const refreshCharacters=async()=>setCharacters(await api<CharacterItem[]>('/api/characters'));
  useEffect(()=>{void refreshAssets().catch(()=>{});void refreshCharacters().catch(()=>{});},[]);
  const sample=(source:string,preview:boolean)=>run(async()=>{await api('/api/jobs',{mode:'sample',source,preview});go('queue');},'Đã xếp lịch dựng phim mẫu.');
  const upload=()=>run(async()=>{
    if(!uploadFile)throw Error('Chọn một file để nhập vào Thư viện.');
    const response=await fetch('/api/library',{method:'POST',headers:{'Content-Type':uploadFile.type||'application/octet-stream',
      'X-Asset-Name':encodeURIComponent(uploadFile.name),'X-Asset-Category':encodeURIComponent(uploadCat),
      'X-Asset-Tags':encodeURIComponent(uploadTags),'X-Asset-Character':encodeURIComponent(uploadChar),
      'X-Asset-License':encodeURIComponent(uploadLicense),'X-Asset-Commercial':encodeURIComponent(uploadCommercial)},body:uploadFile});
    const result=await response.json();
    if(!response.ok)throw Error(result.error);
    setUploadFile(undefined);setUploadTags('');setUploadLicense('');
    await refreshAssets();
  },uploadFile?'Đã nhập asset vào Thư viện.':'');
  const removeAsset=(asset:LibraryAssetItem)=>run(async()=>{
    if(confirmDelete!==asset.id){setConfirmDelete(asset.id);return;}
    await api('/api/library/'+asset.id,undefined,'DELETE');
    setSelected(null);setConfirmDelete('');
    await refreshAssets();
  },'Đã xóa asset.');
  const filtered=assets.filter(a=>(!filterCat||a.category===filterCat)&&(!filterText||a.name.toLowerCase().includes(filterText.toLowerCase())||a.tags.some(t=>t.toLowerCase().includes(filterText.toLowerCase()))));
  const previewUrl=(a:LibraryAssetItem)=>'/api/library/file/'+a.id;
  return <>
    <div className="heading"><div><h1>Thư viện</h1><p>Tài nguyên thật cho phim: ảnh, video, âm thanh, font và Character Bible. Asset lưu trong data/library trên máy này.</p></div></div>
    <div className="segmented library-tabs" style={{maxWidth:520,marginBottom:16}}>
      <button type="button" className={tab==='assets'?'selected':''} onClick={()=>setTab('assets')}>Tài nguyên ({assets.length})</button>
      <button type="button" className={tab==='characters'?'selected':''} onClick={()=>setTab('characters')}>Nhân vật ({characters.length})</button>
      <button type="button" className={tab==='samples'?'selected':''} onClick={()=>setTab('samples')}>Phim mẫu</button>
    </div>
    {tab==='assets'&&<>
      <section className="panel make"><h2>Nhập asset mới</h2>
        <p>Studio kiểm tra file bằng nội dung thật (không tin đuôi file), đo kích thước/thời lượng, lọc SVG nguy hiểm và chống trùng bằng SHA-256 — file trùng sẽ trỏ về asset cũ thay vì tạo bản sao. Giới hạn: ảnh 8 MB (SVG 2 MB), video 64 MB, audio 32 MB, font 8 MB.</p>
        <div className="input-grid">
          <Field label="File"><input type="file" accept=".png,.jpg,.jpeg,.webp,.svg,.mp4,.webm,.wav,.mp3,.m4a,.ogg,.woff,.woff2,.ttf,.otf" onChange={event=>setUploadFile(event.target.files?.[0])}/></Field>
          <SelectField label="Danh mục" value={uploadCat} options={assetCategoryOptions} onChange={setUploadCat}/>
          <Field label="Tag (cách nhau bằng dấu phẩy)"><input value={uploadTags} onChange={event=>setUploadTags(event.target.value)} placeholder="vd: trường học, buổi tối"/></Field>
          <SelectField label="Nhân vật liên quan" value={uploadChar} options={[{value:'',label:'Không gắn nhân vật'},...characters.map(c=>({value:c.id,label:c.name}))]} onChange={setUploadChar}/>
          <Field label="Nguồn / giấy phép"><input value={uploadLicense} onChange={event=>setUploadLicense(event.target.value)} placeholder="vd: tự vẽ, CC0, mua bản quyền…"/></Field>
          <SelectField label="Dùng thương mại" value={uploadCommercial} options={[{value:'unknown',label:'Chưa rõ'},{value:'yes',label:'Được dùng thương mại'},{value:'no',label:'Không được dùng thương mại'}]} onChange={setUploadCommercial}/>
        </div>
        {uploadFile&&<p>Đã chọn: <b>{uploadFile.name}</b> · {size(uploadFile.size)}</p>}
        <button type="button" className="primary" disabled={busy||!uploadFile} onClick={()=>void upload()}><Icon name="plus"/> Nhập vào Thư viện</button>
      </section>
      <div className="input-grid" style={{marginTop:14}}>
        <SelectField label="Lọc theo danh mục" value={filterCat} options={[{value:'',label:'Tất cả danh mục'},...assetCategoryOptions]} onChange={setFilterCat}/>
        <Field label="Tìm theo tên hoặc tag"><input value={filterText} onChange={event=>setFilterText(event.target.value)} placeholder="vd: trường học"/></Field>
      </div>
      {filtered.length?<div className="asset-grid">{filtered.map(a=><button type="button" key={a.id} className={'panel asset-card'+(selected?.id===a.id?' selected':'')} onClick={()=>setSelected(a)}>
        {['png','jpg','jpeg','webp','svg'].includes(a.fileType)?<img src={previewUrl(a)} alt={a.name} loading="lazy"/>:<span className="asset-icon">{a.fileType.toUpperCase()}</span>}
        <div><h3>{a.name}</h3><small>{assetCategoryNames[a.category]} · {size(a.size)}{a.width?` · ${a.width}×${a.height}`:''}{a.durationSec?` · ${a.durationSec.toFixed(1)}s`:''}{a.hasAlpha?' · trong suốt':''}</small></div>
      </button>)}</div>:<Empty>Chưa có asset nào{filterCat||filterText?' khớp bộ lọc':''}. Nhập file ở trên để bắt đầu.</Empty>}
      {selected&&<section className="panel asset-detail"><h2>{selected.name}</h2>
        {['png','jpg','jpeg','webp','svg'].includes(selected.fileType)&&<img src={previewUrl(selected)} alt={selected.name}/>}
        {['mp4','webm'].includes(selected.fileType)&&<video controls src={previewUrl(selected)}/>}
        {['wav','mp3','m4a','ogg'].includes(selected.fileType)&&<audio controls src={previewUrl(selected)}/>}
        <div className="summary-grid">
          <div><strong>{assetCategoryNames[selected.category]}</strong><small>Danh mục</small></div>
          <div><strong>{selected.fileType.toUpperCase()}</strong><small>Loại file</small></div>
          <div><strong>{size(selected.size)}</strong><small>Dung lượng</small></div>
          <div><strong>{selected.width?selected.width+'×'+selected.height:'—'}</strong><small>Kích thước</small></div>
          <div><strong>{selected.durationSec?selected.durationSec.toFixed(1)+' giây':'—'}</strong><small>Thời lượng</small></div>
          <div><strong>{selected.hasAlpha?'Có':'Không'}</strong><small>Kênh trong suốt</small></div>
          <div><strong>{selected.characterId?characters.find(c=>c.id===selected.characterId)?.name??selected.characterId:'—'}</strong><small>Nhân vật</small></div>
          <div><strong>{selected.license||'—'}</strong><small>Nguồn / giấy phép</small></div>
        </div>
        <p>Tag: {selected.tags.join(', ')||'—'}</p>
        <p>SHA-256: <small>{selected.sha256}</small></p>
        {selected.commercialUse==='unknown'&&<div className="callout"><Icon name="warning"/><span>Quyền dùng thương mại chưa rõ — đừng dùng asset này cho video kiếm tiền khi chưa xác minh giấy phép.</span></div>}
        {selected.commercialUse==='no'&&<div className="callout"><Icon name="warning"/><span>Asset này không được dùng thương mại.</span></div>}
        <div className="review-actions">
          <a className="secondary" href={previewUrl(selected)} download={selected.name}>Tải file gốc</a>
          <button type="button" className="secondary" disabled={busy} onClick={()=>void removeAsset(selected)}>{confirmDelete===selected.id?'Bấm lại để xóa hẳn':'Xóa asset'}</button>
        </div>
        <p>Không xóa được asset đang dùng trong project hoặc Character Bible — Studio sẽ báo rõ chỗ đang dùng.</p>
      </section>}
    </>}
    {tab==='characters'&&<CharacterBible characters={characters} assets={assets} run={run} busy={busy} refresh={refreshCharacters}/>}
    {tab==='samples'&&<>
      <div className="sample-grid">
        <article className="panel sample"><span className="side-icon"><Icon name="film"/></span><h2>Tin nhắn từ ngày mai</h2><p>Học đường · 6 cảnh · Tiếng Việt</p><button className="secondary" disabled={busy} onClick={()=>void sample('tomorrow',true)}>Dựng bản xem trước</button></article>
        <article className="panel sample"><span className="side-icon"><Icon name="film"/></span><h2>Phòng chờ chuyến số không</h2><p>Tình cảm · 5 cảnh · Tiếng Việt</p><button className="secondary" disabled={busy} onClick={()=>void sample('station',true)}>Dựng bản xem trước</button></article>
      </div>
      <h2 className="section-title">Bối cảnh vẽ sẵn</h2><div className="library-grid">{Object.entries(locationsLibrary).map(([id,a])=><div className="panel library-item" key={id}><span style={{background:a.accent}}/><div><h3>{a.name}</h3><small>{id}</small></div></div>)}</div>
    </>}
  </>;
}
function CharacterBible({characters,assets,run,busy,refresh}:{characters:CharacterItem[];assets:LibraryAssetItem[];run:Run;busy:boolean;refresh:()=>Promise<void>}){
  const [editing,setEditing]=useState<CharacterItem|null>(null);
  const [isNew,setIsNew]=useState(false);
  const [confirmDelete,setConfirmDelete]=useState('');
  const [poseName,setPoseName]=useState('');
  const [poseAsset,setPoseAsset]=useState('');
  const [form,setForm]=useState<{name:string;basePerson:string;description:string;hair:string;clothing:string;palette:string;profile:string;edgeVoice:string;mode:string;referenceAssetId:string;frontAssetId:string;sideAssetId:string;spriteAssetId:string;spriteCols:number;spriteRows:number;spriteFps:number;videoAssetId:string;layers:Record<string,string>;expressions:Record<string,string>;poses:Record<string,string>}>({name:'',basePerson:'student',description:'',hair:'',clothing:'',palette:'',profile:'narrator',edgeVoice:'vi-VN-NamMinhNeural',mode:'svg',referenceAssetId:'',frontAssetId:'',sideAssetId:'',spriteAssetId:'',spriteCols:4,spriteRows:1,spriteFps:8,videoAssetId:'',layers:{},expressions:{},poses:{}});
  const startNew=()=>{setIsNew(true);setEditing(null);setForm({name:'',basePerson:'student',description:'',hair:'',clothing:'',palette:'',profile:'narrator',edgeVoice:'vi-VN-NamMinhNeural',mode:'svg',referenceAssetId:'',frontAssetId:'',sideAssetId:'',spriteAssetId:'',spriteCols:4,spriteRows:1,spriteFps:8,videoAssetId:'',layers:{},expressions:{},poses:{}});};
  const startEdit=(c:CharacterItem)=>{setIsNew(false);setEditing(c);setForm({name:c.name,basePerson:c.basePerson,description:c.description,hair:c.hair,clothing:c.clothing,palette:c.palette.join(', '),profile:c.voiceProfile.profile,edgeVoice:c.voiceProfile.edgeVoice,mode:c.mode,referenceAssetId:c.referenceAssetId??'',frontAssetId:c.frontAssetId??'',sideAssetId:c.sideAssetId??'',spriteAssetId:c.spriteAssetId??'',spriteCols:c.spriteCols,spriteRows:c.spriteRows,spriteFps:c.spriteFps,videoAssetId:c.videoAssetId??'',layers:c.layers,expressions:c.expressions,poses:c.poses});};
  const imageOptions=(cats:string[])=>assets.filter(a=>cats.includes(a.category)).map(a=>({value:a.id,label:a.name+(a.characterId?' · '+characters.find(c=>c.id===a.characterId)?.name:'')}));
  const save=()=>run(async()=>{
    const payload={name:form.name.trim(),basePerson:form.basePerson,description:form.description,hair:form.hair,clothing:form.clothing,
      palette:form.palette.split(',').map(x=>x.trim()).filter(Boolean),
      voiceProfile:{profile:form.profile,edgeVoice:form.edgeVoice.trim()},mode:form.mode,
      referenceAssetId:form.referenceAssetId||undefined,frontAssetId:form.frontAssetId||undefined,sideAssetId:form.sideAssetId||undefined,
      spriteAssetId:form.spriteAssetId||undefined,spriteCols:form.spriteCols,spriteRows:form.spriteRows,spriteFps:form.spriteFps,
      videoAssetId:form.videoAssetId||undefined,layers:form.layers,expressions:form.expressions,poses:form.poses};
    if(isNew)await api('/api/characters',payload);
    else if(editing)await api('/api/characters/'+editing.id,payload,'PUT');
    setEditing(null);setIsNew(false);await refresh();
  },isNew?'Đã tạo nhân vật.':'Đã lưu nhân vật.');
  const remove=(c:CharacterItem)=>run(async()=>{
    if(confirmDelete!==c.id){setConfirmDelete(c.id);return;}
    await api('/api/characters/'+c.id,undefined,'DELETE');
    setConfirmDelete('');await refresh();
  },'Đã xóa nhân vật.');
  const modeHint:Record<string,string>={svg:'Rig SVG vẽ sẵn của Studio — dùng ngay, không cần ảnh.',png:'Ảnh PNG cắt nền: animate cả hình bằng di chuyển/nghiêng/nhấp nhô, không có xương khớp.',layered:'Artwork nhiều lớp: đầu/thân/tay/chân là ảnh riêng, mỗi lớp cử động riêng.',sprite:'Sprite sheet: chạy từng khung theo thời gian.',video:'Footage video nhân vật (chưa kiểm chứng render trên máy test — xem KNOWN_ISSUES).'};
  return <>
    <p>Nhân vật dùng chung nhiều tập để giữ đúng nhận diện. 6 nhân vật gốc của Studio (Minh, An, Lan/Vy, Hà, Ông Lâm, Người lạ) dùng rig SVG sẵn có.</p>
    <div className="review-actions" style={{marginBottom:12}}><button type="button" className="primary" onClick={startNew}><Icon name="plus"/> Tạo nhân vật mới</button></div>
    <div className="library-grid">{characters.map(c=><div className="panel library-item" key={c.id}>
      <span style={{background:c.palette[0]??'#398d9a'}}/>
      <div><h3>{c.name}</h3><small>{c.mode==='svg'?'Rig SVG':c.mode==='png'?'PNG cắt nền':c.mode==='layered'?'Nhiều lớp':c.mode==='sprite'?'Sprite sheet':'Footage video'}{c.builtin?' · gốc':''}</small></div>
      <div className="review-actions" style={{marginLeft:'auto'}}><button type="button" className="secondary" onClick={()=>startEdit(c)}>Sửa</button>
      {!c.builtin&&<button type="button" className="secondary" disabled={busy} onClick={()=>void remove(c)}>{confirmDelete===c.id?'Bấm lại để xóa':'Xóa'}</button>}</div>
    </div>)}</div>
    {(isNew||editing)&&<section className="panel make" style={{marginTop:14}}>
      <h2>{isNew?'Tạo nhân vật mới':'Sửa nhân vật: '+editing?.name}</h2>
      <div className="input-grid">
        <Field label="Tên nhân vật"><input value={form.name} onChange={event=>setForm({...form,name:event.target.value})} placeholder="vd: Lan"/></Field>
        <SelectField label="Rig SVG gốc (giữ nhận diện + giọng mặc định)" value={form.basePerson} options={Object.entries(castLibrary).map(([value,a])=>({value,label:a.name+' ('+value+')'}))} onChange={value=>setForm({...form,basePerson:value})}/>
        <Field label="Mô tả"><input value={form.description} onChange={event=>setForm({...form,description:event.target.value})} maxLength={200}/></Field>
        <Field label="Tóc"><input value={form.hair} onChange={event=>setForm({...form,hair:event.target.value})}/></Field>
        <Field label="Trang phục"><input value={form.clothing} onChange={event=>setForm({...form,clothing:event.target.value})}/></Field>
        <Field label="Bảng màu (mã hex, cách nhau bằng dấu phẩy)"><input value={form.palette} onChange={event=>setForm({...form,palette:event.target.value})} placeholder="#398d9a, #fab771"/></Field>
      </div>
      <div className="input-grid">
        <SelectField label="Chế độ hoạt ảnh" value={form.mode} options={[{value:'svg',label:'Rig SVG vẽ sẵn'},{value:'png',label:'PNG cắt nền'},{value:'layered',label:'Artwork nhiều lớp'},{value:'sprite',label:'Sprite sheet'},{value:'video',label:'Footage video'}]} onChange={value=>setForm({...form,mode:value})}/>
        <SelectField label="Giọng kể (hồ sơ giọng)" value={form.profile} options={opts(profiles,voiceNames)} onChange={value=>setForm({...form,profile:value,edgeVoice:value==='bright'?'vi-VN-HoaiMyNeural':'vi-VN-NamMinhNeural'})}/>
        <Field label="Tên giọng Edge TTS (vd: vi-VN-NamMinhNeural)"><input value={form.edgeVoice} onChange={event=>setForm({...form,edgeVoice:event.target.value})}/></Field>
      </div>
      <p>{modeHint[form.mode]}</p>
      <div className="input-grid">
        <AssetSelect label="Ảnh tham chiếu" value={form.referenceAssetId} options={imageOptions(['character','character-expression','character-pose'])} onChange={value=>setForm({...form,referenceAssetId:value})}/>
        <AssetSelect label="Ảnh mặt trước" value={form.frontAssetId} options={imageOptions(['character','character-expression','character-pose'])} onChange={value=>setForm({...form,frontAssetId:value})}/>
        <AssetSelect label="Ảnh mặt bên" value={form.sideAssetId} options={imageOptions(['character','character-expression','character-pose'])} onChange={value=>setForm({...form,sideAssetId:value})}/>
      </div>
      {form.mode==='sprite'&&<div className="input-grid">
        <AssetSelect label="Sprite sheet" value={form.spriteAssetId} options={imageOptions(['character'])} onChange={value=>setForm({...form,spriteAssetId:value})}/>
        <Field label="Số cột"><input type="number" min={1} max={16} value={form.spriteCols} onChange={event=>setForm({...form,spriteCols:Number(event.target.value)})}/></Field>
        <Field label="Số hàng"><input type="number" min={1} max={16} value={form.spriteRows} onChange={event=>setForm({...form,spriteRows:Number(event.target.value)})}/></Field>
        <Field label="Khung hình/giây"><input type="number" min={1} max={24} value={form.spriteFps} onChange={event=>setForm({...form,spriteFps:Number(event.target.value)})}/></Field>
      </div>}
      {form.mode==='video'&&<AssetSelect label="Video nhân vật" value={form.videoAssetId} options={assets.filter(a=>a.category==='video').map(a=>({value:a.id,label:a.name}))} onChange={value=>setForm({...form,videoAssetId:value})}/>}
      {form.mode==='layered'&&<><h3>Lớp body-part (mỗi lớp là một ảnh riêng)</h3><div className="input-grid">
        {(['head','torso','arm-left','arm-right','leg-left','leg-right'] as const).map(part=><AssetSelect key={part} label={{head:'Đầu',torso:'Thân','arm-left':'Tay trái','arm-right':'Tay phải','leg-left':'Chân trái','leg-right':'Chân phải'}[part]} value={form.layers[part]??''} options={imageOptions(['character','character-expression','character-pose'])} onChange={value=>setForm({...form,layers:{...form.layers,[part]:value}})}/>)}
      </div></>}
      <h3>Biểu cảm (ảnh thay cho khuôn mặt theo cảm xúc)</h3>
      <div className="input-grid">
        {emotions.map((emotion,i)=><AssetSelect key={emotion} label={['Bình thường','Vui','Buồn','Sợ hãi','Hoảng hốt','Nghi ngờ','Tức giận','Bất ngờ','Bối rối','Căng thẳng'][i]} value={form.expressions[emotion]??''} options={imageOptions(['character-expression','character'])} onChange={value=>setForm({...form,expressions:{...form.expressions,[emotion]:value}})}/>)}
      </div>
      <h3>Tư thế</h3>
      {Object.entries(form.poses).map(([name,assetId])=><p key={name}>{name} · {assets.find(a=>a.id===assetId)?.name??assetId} <button type="button" className="link-btn" onClick={()=>setForm({...form,poses:Object.fromEntries(Object.entries(form.poses).filter(([key])=>key!==name))})}>Bỏ</button></p>)}
      <div className="input-grid">
        <Field label="Tên tư thế mới"><input value={poseName} onChange={event=>setPoseName(event.target.value)} placeholder="vd: ngồi"/></Field>
        <AssetSelect label="Ảnh tư thế" value={poseAsset} options={imageOptions(['character-pose','character'])} onChange={setPoseAsset}/>
      </div>
      <div className="review-actions"><button type="button" className="secondary" disabled={!poseName.trim()||!poseAsset} onClick={()=>{setForm({...form,poses:{...form.poses,[poseName.trim()]:poseAsset}});setPoseName('');setPoseAsset('');}}>Thêm tư thế</button></div>
      <div className="review-actions">
        <button type="button" className="primary" disabled={busy||!form.name.trim()} onClick={()=>void save()}>Lưu nhân vật</button>
        <button type="button" className="secondary" onClick={()=>{setIsNew(false);setEditing(null);}}>Hủy</button>
      </div>
      <p>Hồ sơ giọng (Edge TTS) hiện lưu trong Character Bible để Phase F dùng giọng riêng cho từng nhân vật; ở Phase C render vẫn dùng giọng theo kịch bản.</p>
    </section>}
  </>;
}
type Backup={id:string;created:string;count:number};
function BackupPanel({run,busy}:{run:Run;busy:boolean}){
  const [records,setRecords]=useState<Backup[]>([]);
  const [selected,setSelected]=useState('');
  const [path,setPath]=useState('');
  const refresh=async()=>setRecords(await api<Backup[]>('/api/backups'));
  useEffect(()=>{void refresh().catch(()=>{});},[]);
  return <section className="panel settings tips">
    <h2>Sao lưu phim</h2>
    <p>Sao lưu phim đã tạo, các công đoạn đang lưu và WAV nhập vào thư mục data/backups trong dự án.</p>
    <button className="secondary" disabled={busy} onClick={()=>void run(async()=>{const result=await api<{dir:string}>('/api/backups',{});setPath(result.dir);await refresh();},'Đã tạo bản sao lưu.')}>Tạo bản sao lưu</button>
    {path&&<p className="backup-path">{path}</p>}
    {records.length>0&&<>
      <SelectField label="Bản sao lưu muốn khôi phục" value={selected} onChange={setSelected}
        options={[{value:'',label:'Chọn bản sao lưu'},...records.map(b=>({value:b.id,label:new Date(b.created).toLocaleString('vi-VN')+' · '+b.count+' phim'}))]}/>
      <button className="secondary" disabled={busy||!selected} onClick={()=>void run(async()=>{
        const result=await api<{count:number}>('/api/restore',{id:selected});
        if(!result.count)throw Error('Các tập trong bản sao lưu đã có trong Studio.');
      },'Đã khôi phục phim từ bản sao lưu.')}>Khôi phục tập còn thiếu</button>
    </>}
  </section>;
}
function Settings({state,run,busy,go}:{state:Snapshot;run:Run;busy:boolean;go:(p:Page)=>void}){
  const [language,setLanguage]=useState(state.settings.language);
  const [folder,setFolder]=useState(state.settings.outputDir);
  const save=()=>api('/api/settings',{language,outputDir:folder.trim(),onboarded:true});
  return <>
    <div className="heading"><div><h1>Cài đặt</h1><p>Kiểm tra máy, chọn ngôn ngữ và nơi lưu phim.</p></div></div>
    <div className="settings-grid">
      <section className="panel settings"><h2>Kịch bản</h2>
        <p>Studio không tự viết kịch bản bằng AI. Viết kịch bản bằng AI ngoài (AI Studio, ChatGPT…) rồi dán vào mục Tạo phim → Nhập kịch bản, hoặc dùng nút “Sao chép prompt mẫu” để lấy prompt viết kịch bản đúng định dạng.</p>
      </section>
      <section className="panel settings"><h2>Tài nguyên máy</h2>
        <SystemRow label="Bộ dựng" ok={state.health.renderer.ready} detail={state.health.renderer.browser??'Cần Chrome hoặc Edge'}/>
        <SystemRow label="Lồng tiếng Việt" ok={Boolean(state.health.voice.vi)} detail={voiceDetail(state.health.voice.vi)}/>
        {state.health.voice.vi==='edge'&&<p>Giọng Việt mặc định là Edge TTS (NamMinh / HoaiMy), cần mạng; mất mạng Studio tự dùng Piper hoặc eSpeak. Đặt TWIST_VOICE_PROVIDER=edge/piper/espeak để ép một giọng.</p>}
        {state.health.voice.vi.startsWith('espeak')&&<p>Chạy Setup-Voice.cmd trong thư mục Studio để cài giọng Piper, rồi mở lại Studio.</p>}
        <SelectField label="Ngôn ngữ mặc định" value={language} onChange={value=>setLanguage(value as 'vi'|'en')} options={opts(['vi','en'],['Tiếng Việt','English'])}/>
        <Field label="Thư mục lưu phim"><input value={folder} onChange={event=>setFolder(event.target.value)}/></Field>
        <button className="primary" disabled={busy} onClick={()=>void run(save,'Đã lưu cài đặt.')}>Lưu cài đặt</button>
      </section>
      <section className="panel settings tips"><h2>Sản xuất phim đầu tiên</h2><ol><li>Kiểm tra bộ dựng và giọng đọc ở trên.</li><li>Chọn ngôn ngữ mặc định, thư mục và lưu cài đặt.</li><li>Vào Thư viện để dựng phim mẫu hoặc tạo phim từ kịch bản của bạn.</li></ol><button className="secondary" onClick={()=>go('library')}>Mở thư viện <Icon name="arrow" size={16}/></button></section><BackupPanel run={run} busy={busy}/>
    </div>
  </>;
}
function CoverEditor({episode,film,busy,run}:{episode:Episode;film:Film;busy:boolean;run:Run}){
  // Cover editor (Phase G): khung lấy từ video thật (1080×1920, không upscale
  // từ thumbnail), tiêu đề vẽ bằng canvas trong trình duyệt nên luôn có chữ
  // kể cả khi FFmpeg đi kèm thiếu drawtext. Mỗi tập có khung + tiêu đề riêng.
  const [shotIndex,setShotIndex]=useState(0);
  const [title,setTitle]=useState(film.story.title);
  const [fontId,setFontId]=useState('');
  const [color,setColor]=useState('#FFFFFF');
  const [position,setPosition]=useState('bottom');
  const [fonts,setFonts]=useState<{id:string;name:string}[]>([]);
  const [showZones,setShowZones]=useState(false);
  const [coverVersion,setCoverVersion]=useState(0);
  const [hasCover,setHasCover]=useState(false);
  const canvasRef=useRef<HTMLCanvasElement>(null);
  const videoRef=useRef<HTMLVideoElement>(null);
  const drawToken=useRef(0);
  useEffect(()=>{void api<{id:string;name:string}[]>('/api/library?category=font').then(items=>setFonts(items.map(a=>({id:a.id,name:a.name})))).catch(()=>{});},[]);
  const shot=film.shots[shotIndex]??film.shots[0];
  const frameSeconds=Math.round(((shot.start+Math.floor(shot.frames/2))/30)*10)/10;
  const wrapLines=(text:string,maxChars:number)=>{
    const words=text.split(/\s+/).filter(Boolean);const lines:string[]=[];let current='';
    for(const word of words){const next=current?current+' '+word:word;if(next.length>maxChars&&current){lines.push(current);current=word;}else current=next;}
    if(current)lines.push(current);return lines.slice(0,3);
  };
  const draw=async()=>{
    const token=++drawToken.current;
    const canvas=canvasRef.current,video=videoRef.current;
    if(!canvas||!video)return false;
    const ctx=canvas.getContext('2d');if(!ctx)return false;
    if(video.readyState<1){
      await new Promise<void>((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Không tải được video để lấy khung cover.')),10000);
        const onReady=()=>{clearTimeout(timer);video.removeEventListener('loadedmetadata',onReady);resolve();};
        video.addEventListener('loadedmetadata',onReady);
      });
    }
    if(Math.abs(video.currentTime-frameSeconds)>0.01){
      await new Promise<void>((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Không tua được video tới thời điểm chọn.')),8000);
        const onSeek=()=>{clearTimeout(timer);video.removeEventListener('seeked',onSeek);resolve();};
        video.addEventListener('seeked',onSeek);
        video.currentTime=frameSeconds;
      });
    }
    if(token!==drawToken.current)return false;
    ctx.drawImage(video,0,0,1080,1920);
    const text=title.trim();
    if(text){
      let family='Arial, sans-serif';
      if(fontId){
        try{const face=new FontFace('CoverFont','url(/api/library/file/'+fontId+')');await face.load();document.fonts.add(face);family="'CoverFont', Arial, sans-serif";}
        catch{/* font lỗi thì dùng Arial */}
      }
      const lines=wrapLines(text,20);
      const y=position==='top'?210:position==='center'?960:1500;
      const boxH=lines.length*92+48;
      ctx.fillStyle='rgba(0,0,0,0.45)';
      ctx.fillRect(60,y-boxH/2,960,boxH);
      ctx.font='700 64px '+family;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=color;
      lines.forEach((line,i)=>ctx.fillText(line,540,y+(i-(lines.length-1)/2)*92));
    }
    return true;
  };
  useEffect(()=>{void draw().catch(()=>{});},[shotIndex,title,fontId,color,position,film]);
  const exportCover=()=>run(async()=>{
    if(!await draw())throw Error('Không vẽ được ảnh cover — thử chọn khung khác.');
    const canvas=canvasRef.current;if(!canvas)throw Error('Không có ảnh cover.');
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob)throw Error('Không xuất được ảnh cover.');
    const base64=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Không đọc được ảnh cover.'));reader.readAsDataURL(blob);});
    await api('/api/jobs/'+episode.id+'/cover',{pngBase64:base64});
    setHasCover(true);setCoverVersion(v=>v+1);
  },'Đã xuất cover.png.');
  const autoCover=()=>run(async()=>{
    const result=await api<{ok:boolean;withTitle:boolean;warning?:string}>('/api/jobs/'+episode.id+'/cover',{frameSeconds,title,fontAssetId:fontId||undefined,color,position});
    setHasCover(true);setCoverVersion(v=>v+1);
    if(result.warning)throw Error(result.warning);
  },'Đã tạo cover.png từ video.');
  return <section className="panel"><h2>Cover TikTok</h2>
    <p>Chọn khung, tiêu đề, font, màu và vị trí chữ. Mỗi tập lấy khung + tiêu đề riêng theo kịch bản của tập đó — không dùng chung một cover cho mọi tập.</p>
    <div style={{display:'flex',gap:16,flexWrap:'wrap'}}>
      <div style={{position:'relative',width:270}}>
        <canvas ref={canvasRef} width={1080} height={1920} style={{width:270,height:480,display:'block',background:'#101222'}}/>
        {showZones&&<div style={{position:'absolute',inset:0,pointerEvents:'none',fontSize:11,color:'#fff'}}>
          <div style={{position:'absolute',left:0,right:0,top:0,height:'6.7%',background:'rgba(255,60,60,.28)',borderBottom:'1px dashed #ff5a5a',padding:'2px 6px'}}>Thanh điều hướng trên</div>
          <div style={{position:'absolute',left:'86.3%',right:0,top:'39.6%',height:'35.4%',background:'rgba(255,60,60,.28)',borderLeft:'1px dashed #ff5a5a',padding:'2px 4px'}}>Thanh tương tác phải</div>
          <div style={{position:'absolute',left:0,right:0,top:'84.6%',bottom:0,background:'rgba(255,60,60,.28)',borderTop:'1px dashed #ff5a5a',padding:'2px 6px'}}>Caption + nhạc dưới</div>
          <div style={{position:'absolute',left:0,right:0,top:'6.7%',bottom:'15.4%',border:'1px dashed rgba(120,255,170,.7)'}}/>
        </div>}
        <video ref={videoRef} src={fileUrl(episode,episode.request.preview?'preview.mp4':'final.mp4')} preload="metadata" muted playsInline style={{display:'none'}}/>
      </div>
      <div style={{flex:1,minWidth:240}}>
        <SelectField label="Khung lấy từ cảnh" value={String(shotIndex)} onChange={value=>setShotIndex(Number(value))} options={film.shots.map((s,i)=>({value:String(i),label:'Cảnh '+(i+1)+' · '+locationsLibrary[s.location].name+' · '+(((s.start+Math.floor(s.frames/2))/30).toFixed(1))+'s'}))}/>
        <Field label="Tiêu đề trên cover"><input value={title} maxLength={90} onChange={event=>setTitle(event.target.value)}/></Field>
        <div className="input-grid">
          <SelectField label="Font chữ" value={fontId} onChange={setFontId} options={[{value:'',label:'Arial (mặc định)'},...fonts.map(f=>({value:f.id,label:f.name}))]}/>
          <Field label="Màu chữ"><input type="color" value={color} onChange={event=>setColor(event.target.value)}/></Field>
          <SelectField label="Vị trí chữ" value={position} onChange={setPosition} options={[{value:'top',label:'Trên'},{value:'center',label:'Giữa'},{value:'bottom',label:'Dưới'}]}/>
        </div>
        <div className="review-actions">
          <button type="button" className="secondary" onClick={()=>setShowZones(v=>!v)}>{showZones?'Ẩn vùng an toàn':'Hiện vùng an toàn'}</button>
          <button type="button" className="secondary" disabled={busy} onClick={autoCover}>Tạo cover tự động</button>
          <button type="button" className="primary" disabled={busy} onClick={exportCover}>Xuất cover.png</button>
        </div>
        <p>“Xuất cover.png” vẽ bằng trình duyệt nên luôn có chữ. “Tạo cover tự động” dùng FFmpeg trên máy — chữ chỉ vẽ được khi có ffmpeg đầy đủ (drawtext).</p>
        {hasCover&&<p>Đã lưu cover.png — <a href={fileUrl(episode,'cover.png')+'?v='+coverVersion+'&download'}>tải cover</a></p>}
      </div>
    </div>
  </section>;
}
function Review({episode,busy,run,back,go}:{episode:Episode;busy:boolean;run:Run;back:()=>void;go:(p:Page)=>void}){
  const [film,setFilm]=useState<Film>();
  const [report,setReport]=useState<{width:number;height:number;renderSeconds:number;spokenClips:number;cueCount:number}>();
  const [shot,setShot]=useState(0);
  const [voice,setVoice]=useState<Story['voice']>('narrator');
  const [preview,setPreview]=useState(episode.request.preview);
  const [playPreview,setPlayPreview]=useState(episode.request.preview);
  const [showSafeZones,setShowSafeZones]=useState(false);
  const [error,setError]=useState('');
  const [draft,setDraft]=useState<Story>();
  const videoRef=useRef<HTMLVideoElement|null>(null);
  const seekTo=(seconds:number)=>{const v=videoRef.current;if(v){v.currentTime=seconds;void v.play().catch(()=>{});}};
  useEffect(()=>{
    let current=true;
    void Promise.all([api<Film>(fileUrl(episode,'storyboard.json')),api<typeof report>(fileUrl(episode,'quality-report.json'))]).then(([value,quality])=>{
      if(current){setFilm(value);setDraft(value.story);setVoice(value.story.voice);setReport(quality);}
    }).catch(e=>{if(current)setError(String(e.message));});
    return ()=>{current=false;};
  },[episode.id]);
  const source=episode.request.preview?'preview.mp4':'final.mp4';
  const redo=(edited:boolean)=>run(async()=>{
    await api('/api/jobs/'+episode.id+'/revision',{preview,voice,script:edited?JSON.stringify(draft):undefined});
    back();go('queue');
  },'Đã xếp lịch dựng phiên bản mới.');
  const updateScene=(change:Partial<Story['scenes'][number]>)=>setDraft(current=>current?{...current,scenes:current.scenes.map((item,i)=>i===shot?{...item,...change}:item)}:current);
  return <>
    <button className="link-btn back" onClick={back}><Icon name="back" size={17}/> Quay lại</button>
    <div className="heading"><div><h1>{episode.title}</h1><p>{[genre(episode.genre),duration(episode.duration),episode.language==='vi'?'Tiếng Việt':'English',episode.approved?'Đã duyệt':null].filter(Boolean).join(' · ')}</p><Badge status={episode.status}/></div>
      <a className="primary" href={fileUrl(episode,source)+'?download'}><Icon name="download"/> Xuất MP4</a></div>
    <div className="review-layout">
      <section className="panel player"><div style={{position:'relative'}}>
        <video ref={videoRef} controls playsInline preload="metadata" src={fileUrl(episode,playPreview?'preview.mp4':source)} poster={fileUrl(episode,'thumbnail.png')}/>
        {showSafeZones&&<div style={{position:'absolute',inset:0,pointerEvents:'none',fontSize:11,color:'#fff'}}>
          <div style={{position:'absolute',left:0,right:0,top:0,height:'6.7%',background:'rgba(255,60,60,.28)',borderBottom:'1px dashed #ff5a5a',padding:'2px 6px'}}>Thanh điều hướng trên</div>
          <div style={{position:'absolute',left:'86.3%',right:0,top:'39.6%',height:'35.4%',background:'rgba(255,60,60,.28)',borderLeft:'1px dashed #ff5a5a',padding:'2px 4px'}}>Thanh tương tác phải</div>
          <div style={{position:'absolute',left:0,right:0,top:'84.6%',bottom:0,background:'rgba(255,60,60,.28)',borderTop:'1px dashed #ff5a5a',padding:'2px 6px'}}>Caption + nhạc dưới</div>
          <div style={{position:'absolute',left:0,right:0,top:'6.7%',bottom:'15.4%',border:'1px dashed rgba(120,255,170,.7)'}}/>
        </div>}
      </div>
      {film&&film.shots[shot]&&<div style={{marginTop:12}}>
        <div className="section-heading"><h3 style={{margin:0}}>Phụ đề — Cảnh {shot+1}</h3><span className="muted">{film.shots[shot].cues.length} cue · bấm mốc giờ để nhảy tới</span></div>
        {film.shots[shot].cues.length===0?<p className="muted">Cảnh này không có phụ đề.</p>:
        <ul className="checkline">{film.shots[shot].cues.map((c,i)=><li key={i}><button type="button" className="link-btn" onClick={()=>seekTo(c.start)}>{c.start.toFixed(1)}s – {c.end.toFixed(1)}s</button> · {c.text}</li>)}</ul>}
      </div>}
      </section>
      <section className="panel review-data">
        {error&&<p className="job-error">{error}</p>}
        <h2>Thông tin render</h2>
        <p>{report?report.width+' × '+report.height+' · '+report.renderSeconds.toFixed(1)+' giây dựng · '+report.spokenClips+' đoạn thoại · '+report.cueCount+' đoạn phụ đề':'Đang đọc báo cáo…'}</p>
        <div className="review-actions">
          {!episode.request.preview&&<button className="secondary" onClick={()=>setPlayPreview(value=>!value)}>{playPreview?'Xem Full HD':'Xem bản nhẹ'}</button>}
          <button className="secondary" onClick={()=>setShowSafeZones(value=>!value)}>{showSafeZones?'Ẩn vùng an toàn TikTok':'Hiện vùng an toàn TikTok'}</button>
          {!episode.sample&&<button className="secondary" disabled={busy||episode.approved} onClick={()=>void run(()=>api('/api/jobs/'+episode.id+'/action',{action:'approve'}),'Đã duyệt phim.')}>Duyệt phim</button>}
          <button className="secondary" disabled={busy} onClick={()=>void run(()=>api('/api/jobs/'+episode.id+'/folder',{}))}>Mở thư mục</button>
          <a href={fileUrl(episode,'subtitles.srt')+'?download'} className="secondary">Phụ đề SRT</a>
          <a href={fileUrl(episode,'subtitles.vtt')+'?download'} className="secondary">Phụ đề VTT</a>
          <a href={fileUrl(episode,'script.txt')+'?download'} className="secondary">Kịch bản</a>
          <a href={fileUrl(episode,'script.md')+'?download'} className="secondary">Kịch bản .md</a>
          <a href={fileUrl(episode,'cover.png')+'?download'} className="secondary">Cover</a>
          <a href={fileUrl(episode,'contact-sheet.png')+'?download'} className="secondary">Contact sheet</a>
          <a href={fileUrl(episode,'tiktok-caption.txt')+'?download'} className="secondary">Caption TikTok</a>
          <a href={fileUrl(episode,'hashtags.txt')+'?download'} className="secondary">Hashtag</a>
          <a href={fileUrl(episode,'render-info.json')+'?download'} className="secondary">Render info</a>
          <a href={fileUrl(episode,'asset-licenses.json')+'?download'} className="secondary">Giấy phép asset</a>
          <a href={fileUrl(episode,'quality-report.json')+'?download'} className="secondary">Báo cáo</a>
        </div>
        {draft&&film&&<><h2>Cảnh và lời thoại</h2><div className="scene-picker">{film.shots.map((item,i)=><button type="button" key={item.id} className={i===shot?'selected':''} onClick={()=>{setShot(i);seekTo(item.start);}}>{i+1} · {locationsLibrary[item.location].name}</button>)}</div>
          <Field label="Lời kể"><textarea rows={4} value={draft.scenes[shot].narration} onChange={event=>updateScene({narration:event.target.value})}/></Field>
          {draft.scenes[shot].dialogue.map((line,i)=><Field key={i} label={'Thoại · '+castLibrary[line.speaker].name}><textarea value={line.text} onChange={event=>updateScene({dialogue:draft.scenes[shot].dialogue.map((item,j)=>j===i?{...item,text:event.target.value}:item)})}/></Field>)}
          <div className="input-grid">
            <SelectField label="Bối cảnh" value={draft.scenes[shot].location} options={Object.entries(locationsLibrary).map(([value,item])=>({value,label:item.name}))} onChange={value=>updateScene({location:value as Story['scenes'][number]['location']})}/>
            <SelectField label="Giọng kể" value={voice} options={opts(profiles,voiceNames)} onChange={value=>setVoice(value as Story['voice'])}/>
          </div>
          <details className="advanced"><summary>Góc máy và chuyển động</summary><div className="input-grid">
            <SelectField label="Góc máy" value={draft.scenes[shot].shot} options={opts(shots,['Toàn cảnh mở đầu','Toàn cảnh','Trung cảnh','Cận cảnh','Đặc tả','Qua vai','Góc nhìn nhân vật'])} onChange={value=>updateScene({shot:value as Story['scenes'][number]['shot']})}/>
            <SelectField label="Chuyển động máy" value={draft.scenes[shot].move} options={opts(moves,['Giữ máy','Tiến vào','Lùi ra','Quét ngang','Lia dọc','Bám theo','Rung nhẹ','Đổi nét','Khung nghiêng','Mở chi tiết','Zoom chậm'])} onChange={value=>updateScene({move:value as Story['scenes'][number]['move']})}/>
            {draft.scenes[shot].actors[0]&&<>
              <SelectField label="Hành động nhân vật chính" value={draft.scenes[shot].actors[0].action} options={opts(actions,['Đứng yên','Đi bộ','Chạy','Nhìn trái','Nhìn phải','Quay người','Chớp mắt','Nói','Vươn tay','Nhặt vật','Cầm điện thoại','Đọc tin nhắn','Mở cửa','Gõ cửa','Ngồi','Đứng lên','Lùi lại','Giật mình','Sợ hãi','Ngã','Chỉ tay','Ra hiệu'])} onChange={value=>updateScene({actors:draft.scenes[shot].actors.map((actor,i)=>i?actor:{...actor,action:value as typeof actions[number]})})}/>
              <SelectField label="Biểu cảm nhân vật chính" value={draft.scenes[shot].actors[0].expression} options={opts(emotions,['Bình thường','Vui','Buồn','Sợ hãi','Hoảng hốt','Nghi ngờ','Tức giận','Bất ngờ','Bối rối','Căng thẳng'])} onChange={value=>updateScene({actors:draft.scenes[shot].actors.map((actor,i)=>i?actor:{...actor,expression:value as typeof emotions[number]})})}/>
            </>}
          </div></details>
          <label className="checkline"><input type="checkbox" checked={preview} onChange={event=>setPreview(event.target.checked)}/> Dựng bản xem trước</label>
          <div className="review-actions"><button type="button" className="primary" disabled={busy} onClick={()=>void redo(true)}>Lưu chỉnh sửa và dựng</button>
            <button type="button" className="secondary" disabled={busy} onClick={()=>void redo(false)}>Dựng lại</button></div>
        </>}
      </section>
    </div>
    {draft&&film&&<CoverEditor episode={episode} film={film} busy={busy} run={run}/>}
  </>;
}
type ProjectListItem={id:string;title:string;storyTitle:string;updatedAt:string;storyHash:string};
/** Storyboard editor (Phase I): sửa kịch bản từng cảnh trên project đã lưu.
 *  Thumbnail là ô màu theo bối cảnh + ghi rõ "Chưa có thumbnail" cho tới khi
 *  render xong — không giả vờ có ảnh video trước khi dựng. */
function Storyboard({run,go,busy}:{run:Run;go:(p:Page)=>void;busy:boolean}){
  const [projects,setProjects]=useState<ProjectListItem[]>([]);
  const [selectedId,setSelectedId]=useState('');
  const [data,setData]=useState<{story:Story;manifest:ProductionManifest}|null>(null);
  const [shot,setShot]=useState(0);
  const [error,setError]=useState('');
  const [assets,setAssets]=useState<LibraryAssetItem[]>([]);
  useEffect(()=>{void api<ProjectListItem[]>('/api/projects').then(setProjects).catch(()=>{});
    void api<LibraryAssetItem[]>('/api/library').then(setAssets).catch(()=>{});},[]);
  const assetName=(id?:string)=>id?assets.find(a=>a.id===id)?.name??id:'';
  const loadProject=(id:string)=>{setSelectedId(id);setShot(0);setError('');
    void api<{story:Story;manifest:ProductionManifest}>('/api/projects/'+id).then(setData).catch(e=>setError(e.message));};
  const updateScene=(change:Partial<Story['scenes'][number]>)=>setData(current=>current?{...current,story:{...current.story,scenes:current.story.scenes.map((item,i)=>i===shot?{...item,...change}:item)}}:current);
  const save=()=>run(async()=>{
    if(!data)throw Error('Chưa chọn project.');
    validateStory(data.story);
    await api('/api/projects/'+selectedId,{story:data.story},'PUT');
  },'Đã lưu thay đổi vào project.');
  const produce=()=>run(async()=>{
    if(!data)throw Error('Chưa chọn project.');
    await api('/api/jobs',{mode:'import',language:data.story.language,genre:data.story.genre,style:data.story.style,seconds:45,script:'',preview:false,voice:data.story.voice,subtitleStyle:data.story.subtitleStyle,projectId:selectedId});
    go('queue');
  },'Đã thêm phim vào hàng đợi render.');
  const scene=data?.story.scenes[shot];
  const manifestScene=scene?data?.manifest.scenes.find(s=>s.sceneId===scene.id):undefined;
  return <>
    <div className="section-heading"><h2>Storyboard</h2><span className="muted">Sửa từng cảnh trên project đã lưu, rồi sản xuất từ chính project đó.</span></div>
    <div className="panel" style={{marginBottom:16}}>
      <div className="input-grid" style={{gridTemplateColumns:'1fr auto'}}>
        <label><span>Project đã lưu</span><select value={selectedId} onChange={e=>loadProject(e.target.value)}>
          <option value="">Chọn project…</option>
          {projects.map(p=><option key={p.id} value={p.id}>{p.storyTitle||p.title}</option>)}
        </select></label>
        <button type="button" className="secondary" onClick={()=>go('create')}>Mở trình nhập kịch bản</button>
      </div>
      {error&&<p className="error">{error}</p>}
      {projects.length===0&&<p className="muted">Chưa có project nào. Vào “Nhập kịch bản” để import kịch bản và lưu project trước.</p>}
    </div>
    {data&&scene&&<>
      <div className="scene-picker" role="tablist" aria-label="Danh sách cảnh">
        {data.story.scenes.map((item,i)=>{
          const loc=locationsLibrary[item.location];
          const ms=data.manifest.scenes.find(s=>s.sceneId===item.id);
          const twist=data.story.twists.some(t=>t.scene===item.id);
          return <button key={item.id} type="button" role="tab" aria-selected={i===shot} className={'slot'+(i===shot?' active':'')} onClick={()=>setShot(i)}>
            <span className="slot-thumb" style={{background:loc?.accent||'#1c2333'}}>{i+1}</span>
            <span className="slot-label">Cảnh {i+1} · {loc?.name||item.location}</span>
            <span className="slot-meta">{item.seconds}s · {item.actors.length} nhân vật{twist?' · ◆ Twist':''}</span>
            <span className="slot-meta">{ms?.backgroundAsset?('Nền: '+assetName(ms.backgroundAsset)):'Chưa gán nền'}</span>
          </button>;
        })}
      </div>
      <div className="review-layout" style={{marginTop:16}}>
        <div className="panel">
          <div className="slot-thumb" style={{width:'100%',height:180,background:locationsLibrary[scene.location]?.accent||'#1c2333',display:'flex',alignItems:'center',justifyContent:'center',flexDirection:'column',gap:6}}>
            <span style={{fontSize:28}}>🎬</span>
            <span style={{fontSize:12,color:'#fff'}}>Chưa có thumbnail — có sau khi dựng xong</span>
            <span style={{fontSize:12,color:'#fff'}}>{locationsLibrary[scene.location]?.name||scene.location} · {shotNames[shots.indexOf(scene.shot)]||scene.shot} · {moveNames[moves.indexOf(scene.move)]||scene.move}</span>
          </div>
          <div className="summary-grid" style={{marginTop:12}}>
            <div className="stat"><strong>{scene.seconds}s</strong><span>Thời lượng</span></div>
            <div className="stat"><strong>{scene.actors.join(', ')||'—'}</strong><span>Nhân vật</span></div>
            <div className="stat"><strong>{scene.props.join(', ')||'—'}</strong><span>Đạo cụ</span></div>
            <div className="stat"><strong>{manifestScene?.backgroundAsset?assetName(manifestScene.backgroundAsset):'Chưa gán'}</strong><span>Asset nền</span></div>
          </div>
          <p className="muted" style={{marginTop:10}}>Âm thanh: {(scene.sounds||[]).join(', ')||'—'} · Nhịp: {beatNames[['hook','setup','escalation','reveal','ending'].indexOf(scene.beat)]||scene.beat} · {data.story.twists.some(t=>t.scene===scene.id)?'◆ Cảnh twist':'Không phải cảnh twist'}</p>
        </div>
        <div className="panel">
          <h3 style={{marginTop:0}}>Sửa cảnh {shot+1}</h3>
          <div className="input-grid">
            <label><span>Bối cảnh</span><select value={scene.location} onChange={e=>updateScene({location:e.target.value as Story['scenes'][number]['location']})}>
              {Object.entries(locationsLibrary).map(([key,item])=><option key={key} value={key}>{item.name}</option>)}
            </select></label>
            <label><span>Góc máy</span><select value={scene.shot} onChange={e=>updateScene({shot:e.target.value as Story['scenes'][number]['shot']})}>
              {shots.map((s,i)=><option key={s} value={s}>{shotNames[i]}</option>)}
            </select></label>
            <label><span>Chuyển động camera</span><select value={scene.move} onChange={e=>updateScene({move:e.target.value as Story['scenes'][number]['move']})}>
              {moves.map((m,i)=><option key={m} value={m}>{moveNames[i]}</option>)}
            </select></label>
            <label><span>Thời lượng (giây)</span><input type="number" min={1.5} max={18} step={0.5} value={scene.seconds} onChange={e=>updateScene({seconds:Number(e.target.value)||scene.seconds})}/></label>
          </div>
          <label><span>Lời kể</span><textarea rows={3} value={scene.narration} onChange={e=>updateScene({narration:e.target.value})}/></label>
          {scene.dialogue.map((line,i)=><label key={i}><span>Thoại — {line.speaker}</span><textarea rows={2} value={line.text} onChange={e=>updateScene({dialogue:scene.dialogue.map((d,j)=>j===i?{...d,text:e.target.value}:d)})}/></label>)}
          {scene.dialogue.length===0&&<p className="muted">Cảnh này không có thoại.</p>}
          <label><span>Hướng dẫn hình ảnh</span><textarea rows={2} value={scene.visual} onChange={e=>updateScene({visual:e.target.value})}/></label>
          <div className="review-actions">
            <button type="button" className="primary" onClick={save} disabled={busy}>Lưu thay đổi</button>
            <button type="button" className="secondary" onClick={produce} disabled={busy}>🎬 PRODUCE FILM</button>
          </div>
        </div>
      </div>
    </>}
  </>;
}
type MixReportItem={durationSec:number;peak:number;peakDb:number;rmsDb:number;loudnessDb:number;clippedSamples:number;clippedSec:number;silenceSec:number;silenceRatio:number;trackPeaks:Record<string,number>;warnings:string[];voiceProvider?:string};
/** Audio Studio (Phase I): kho SFX tổng hợp + preset phụ đề + báo cáo mix đo
 *  thật từng phim. Không bịa số — phim chưa render thì ghi rõ chưa có báo cáo. */
function AudioStudio({state}:{state:Snapshot}){
  const [sfx,setSfx]=useState<{id:string;category:string;name:string;description:string;sound:string|null}[]>([]);
  const [presets,setPresets]=useState<{id:string;name:string;description:string;fontSize:number;fontWeight:number}[]>([]);
  const [reports,setReports]=useState<{id:string;title?:string;report:MixReportItem|null}[]>([]);
  const [counts,setCounts]=useState({music:0,sfx:0});
  useEffect(()=>{
    void api<{items:{id:string;category:string;name:string;description:string;sound:string|null}[]}>('/api/sfx').then(r=>setSfx(r.items)).catch(()=>{});
    void api<{items:{id:string;name:string;description:string;fontSize:number;fontWeight:number}[]}>('/api/subtitle-presets').then(r=>setPresets(r.items)).catch(()=>{});
    void api<LibraryAssetItem[]>('/api/library?category=music').then(a=>setCounts(c=>({...c,music:a.length}))).catch(()=>{});
    void api<LibraryAssetItem[]>('/api/library?category=sfx').then(a=>setCounts(c=>({...c,sfx:a.length}))).catch(()=>{});
    const targets=[...state.jobs.filter(j=>j.status==='completed'),...state.examples];
    void Promise.all(targets.map(async e=>({id:e.id,title:e.title,report:await api<MixReportItem>(fileUrl(e,'audio-report.json')).catch(()=>null)}))).then(setReports);
  },[]);
  const categories=[...new Set(sfx.map(s=>s.category))];
  return <>
    <div className="section-heading"><h2>Audio Studio</h2><span className="muted">Âm thanh tổng hợp, preset phụ đề và báo cáo mix đo thật từng phim.</span></div>
    <div className="summary-grid">
      <div className="stat"><strong>{sfx.length}</strong><span>Hiệu ứng âm thanh tổng hợp</span></div>
      <div className="stat"><strong>{presets.length}</strong><span>Preset phụ đề</span></div>
      <div className="stat"><strong>{counts.music}</strong><span>Nhạc nền đã import</span></div>
      <div className="stat"><strong>{counts.sfx}</strong><span>Âm thanh đã import</span></div>
    </div>
    <section className="panel" style={{marginTop:16}}>
      <h3 style={{marginTop:0}}>Báo cáo mix theo phim</h3>
      {reports.length===0?<Empty>Chưa có phim hoàn thành.</Empty>:<table className="data-table"><thead><tr><th>Tập</th><th>Thời lượng</th><th>Peak</th><th>RMS</th><th>Im lặng</th><th>Cắt clip</th><th>Cảnh báo</th></tr></thead><tbody>
        {reports.map(r=>r.report?<tr key={r.id}><td>{r.title||r.id}</td><td>{r.report.durationSec.toFixed(1)}s</td><td>{r.report.peakDb.toFixed(1)} dB</td><td>{r.report.rmsDb.toFixed(1)} dB</td><td>{r.report.silenceSec.toFixed(1)}s</td><td>{r.report.clippedSamples}</td><td>{r.report.warnings.length?r.report.warnings.join('; '):'—'}</td></tr>
        :<tr key={r.id}><td>{r.title||r.id}</td><td colSpan={6}>Chưa có báo cáo mix — phim chưa render xong hoặc chưa có file audio-report.json.</td></tr>)}
      </tbody></table>}
      <p className="muted">Âm lượng từng track, nhạc nền và ducking được chỉnh theo từng project ở bước “Tạo sản xuất” (wizard) — Audio Studio chỉ hiển thị số đo thật, không chỉnh sửa song song.</p>
    </section>
    <div className="create-layout" style={{marginTop:16}}>
      <section className="panel"><h3 style={{marginTop:0}}>Thư viện hiệu ứng âm thanh</h3>
        {categories.map(c=><div key={c}><h4>{c}</h4><ul className="checkline">{sfx.filter(s=>s.category===c).map(s=><li key={s.id}><strong>{s.name}</strong> — {s.description} {s.sound?'(âm tổng hợp sẵn)':'(cần asset import)'}</li>)}</ul></div>)}
      </section>
      <section className="panel"><h3 style={{marginTop:0}}>Preset phụ đề</h3>
        <ul className="checkline">{presets.map(p=><li key={p.id}><strong>{p.name}</strong> — {p.description} (cỡ {p.fontSize}px, đậm {p.fontWeight})</li>)}</ul>
        <p className="muted">Preset và font được chọn theo từng project ở wizard; highlight theo từ là ước lượng theo thời lượng (không có timestamp âm vị thật).</p>
      </section>
    </div>
  </>;
}
type SnapItem={episodeId:string;label:string;at:string;views:number;likes:number;comments:number;shares:number;favorites:number;newFollowers:number;avgWatchSec:number;completionRate:number;durationSec:number;searchTraffic?:number};
type AnalyticsEpisodeItem={meta:{episodeId:string;title:string;genre:string;profile?:string;durationSec:number;openingShot?:string;subtitleStyle?:string;visualStyle?:string;endingBeat:string;seriesName:string;jobId?:string;notes:string};snapshots:SnapItem[]};
type AnalyticsSummaryData={episodes:number;withData:number;totalViews:number;comparisons:{dimension:string;groups:{key:string;episodes:number;views:number;avgEngagement:number|null;avgWatchPct:number|null;avgCompletion:number|null}[];episodesWithoutData:number}[];suggestions:{text:string;evidence:string}[];disclaimer:string};
const dimensionNames:Record<string,string>={genre:'Thể loại',profile:'Hồ sơ TikTok',openingShot:'Shot mở đầu',subtitleStyle:'Kiểu phụ đề',visualStyle:'Phong cách hình ảnh',durationBucket:'Độ dài video',endingBeat:'Kiểu kết'};
const latestSnap=(ep:AnalyticsEpisodeItem)=>{for(const l of ['7d','72h','24h']){const found=ep.snapshots.find(s=>s.label===l);if(found)return found;}return null;};
const ratesOf=(s:SnapItem)=>({eng:s.views>0?Math.round(((s.likes+s.comments+s.shares+s.favorites)/s.views)*1000)/10:null,share:s.views>0?Math.round((s.shares/s.views)*1000)/10:null,save:s.views>0?Math.round((s.favorites/s.views)*1000)/10:null,follow:s.views>0?Math.round((s.newFollowers/s.views)*1000)/10:null,watch:s.durationSec>0?Math.round((s.avgWatchSec/s.durationSec)*1000)/10:null});
const pct=(v:number|null)=>v===null?'—':v.toFixed(1)+'%';
/** TikTok Analytics (Phase I): số liệu NHẬP TAY từ TikTok Studio, lưu local.
 *  Không dùng TikTok API, không biết thuật toán TikTok, không hứa lượt xem. */
function AnalyticsPage({state,run}:{state:Snapshot;run:Run}){
  const [data,setData]=useState<{episodes:AnalyticsEpisodeItem[];summary:AnalyticsSummaryData}|null>(null);
  const [addSource,setAddSource]=useState('');
  const [manualTitle,setManualTitle]=useState('');
  const [manualGenre,setManualGenre]=useState('');
  const [snapEpisode,setSnapEpisode]=useState('');
  const [snapLabel,setSnapLabel]=useState('24h');
  const [snapAt,setSnapAt]=useState(new Date().toISOString().slice(0,10));
  const [views,setViews]=useState('');const [likes,setLikes]=useState('');const [comments,setComments]=useState('');
  const [shares,setShares]=useState('');const [favorites,setFavorites]=useState('');const [followers,setFollowers]=useState('');
  const [avgWatch,setAvgWatch]=useState('');const [completion,setCompletion]=useState('');const [dur,setDur]=useState('');const [search,setSearch]=useState('');
  const [confirm,setConfirm]=useState('');
  const refresh=async()=>setData(await api<{episodes:AnalyticsEpisodeItem[];summary:AnalyticsSummaryData}>('/api/analytics'));
  useEffect(()=>{void refresh().catch(()=>{});},[]);
  const completed=[...state.jobs.filter(j=>j.status==='completed'),...state.examples];
  useEffect(()=>{const ep=data?.episodes.find(e=>e.meta.episodeId===snapEpisode);if(ep&&!dur)setDur(String(ep.meta.durationSec||''));},[snapEpisode]);
  const deriveMeta=async(job:Episode)=>{
    const film=await api<Film>(fileUrl(job,'storyboard.json')).catch(()=>null);
    const manifest=await api<ProductionManifest>(fileUrl(job,'production-manifest.json')).catch(()=>null);
    const quality=await api<{duration:number}>(fileUrl(job,'quality-report.json')).catch(()=>null);
    const story=film?.story;
    return {episodeId:job.id,title:story?.title??job.title??job.id,genre:story?.genre??job.genre??'',
      profile:manifest?.render.profile,durationSec:Math.round(quality?.duration??story?.scenes.reduce((n,s)=>n+s.seconds,0)??0),
      openingShot:film?.shots[0]?.shot,subtitleStyle:story?.subtitleStyle,visualStyle:story?.style,
      endingBeat:story?.scenes.at(-1)?.beat??'',seriesName:manifest?.series.name??'',jobId:job.id};
  };
  const addEpisode=()=>run(async()=>{
    let meta;
    if(addSource==='manual'){
      if(!manualTitle.trim())throw Error('Nhập tên tập.');
      meta={episodeId:'manual-'+Date.now().toString(36),title:manualTitle.trim(),genre:manualGenre.trim(),durationSec:0,endingBeat:'',seriesName:''};
    }else{
      const job=completed.find(e=>e.id===addSource);
      if(!job)throw Error('Chọn một phim đã hoàn thành.');
      meta=await deriveMeta(job);
    }
    await api('/api/analytics/episodes',meta);
    await refresh();
  },'Đã thêm tập vào Analytics.');
  const addSnapshot=()=>run(async()=>{
    if(!snapEpisode)throw Error('Chọn một tập.');
    const meta=data?.episodes.find(e=>e.meta.episodeId===snapEpisode)?.meta;
    const durationSec=Number(dur)||meta?.durationSec||0;
    if(durationSec<=0)throw Error('Nhập thời lượng video (giây).');
    await api('/api/analytics/snapshots',{episodeId:snapEpisode,label:snapLabel,at:snapAt||new Date().toISOString().slice(0,10),
      views:Number(views)||0,likes:Number(likes)||0,comments:Number(comments)||0,shares:Number(shares)||0,favorites:Number(favorites)||0,
      newFollowers:Number(followers)||0,avgWatchSec:Number(avgWatch)||0,completionRate:Number(completion)||0,
      durationSec,searchTraffic:search.trim()?Number(search):undefined});
    await refresh();
  },'Đã lưu snapshot.');
  const removeEpisode=(id:string)=>run(async()=>{await api('/api/analytics/episodes/'+id,undefined,'DELETE');await refresh();},'Đã xóa tập khỏi Analytics.');
  const removeSnapshot=(episodeId:string,label:string)=>run(async()=>{await api('/api/analytics/snapshots/'+episodeId+'/'+label,undefined,'DELETE');await refresh();},'Đã xóa snapshot.');
  const selectedEp=data?.episodes.find(e=>e.meta.episodeId===snapEpisode);
  return <>
    <div className="section-heading"><h2>TikTok Analytics</h2><span className="muted">Số liệu nhập tay từ TikTok Studio — Studio không tự lấy số liệu, không biết thuật toán TikTok.</span></div>
    {data&&<div className="summary-grid">
      <div className="stat"><strong>{data.summary.episodes}</strong><span>Tập đang theo dõi</span></div>
      <div className="stat"><strong>{data.summary.withData}</strong><span>Tập đã có số liệu</span></div>
      <div className="stat"><strong>{data.summary.totalViews.toLocaleString('vi-VN')}</strong><span>Tổng lượt xem (mốc mới nhất)</span></div>
      <div className="stat"><strong>{data.summary.suggestions.length}</strong><span>Gợi ý từ số liệu</span></div>
    </div>}
    <section className="panel" style={{marginTop:16}}>
      <h3 style={{marginTop:0}}>Thêm tập phim theo dõi</h3>
      <div className="input-grid" style={{gridTemplateColumns:'1fr 1fr auto'}}>
        <label><span>Phim đã hoàn thành</span><select value={addSource} onChange={e=>setAddSource(e.target.value)}>
          <option value="">Chọn phim…</option>
          {completed.map(j=><option key={j.id} value={j.id}>{j.title||j.id}</option>)}
          <option value="manual">Nhập tay (phim ngoài Studio)</option>
        </select></label>
        {addSource==='manual'&&<><label><span>Tên tập</span><input value={manualTitle} onChange={e=>setManualTitle(e.target.value)}/></label>
        <label><span>Thể loại</span><input value={manualGenre} onChange={e=>setManualGenre(e.target.value)} placeholder="Mystery"/></label></>}
        <button type="button" className="secondary" onClick={addEpisode} disabled={!addSource}>Thêm tập</button>
      </div>
    </section>
    <section className="panel" style={{marginTop:16}}>
      <div className="section-heading"><h3 style={{margin:0}}>Bảng số liệu</h3><a className="secondary" href="/api/analytics/export" download>Xuất CSV</a></div>
      {!data?<p>Đang đọc dữ liệu…</p>:data.episodes.length===0?<Empty>Chưa có tập nào. Thêm một tập ở trên rồi nhập số liệu từ TikTok Studio.</Empty>:
      <table className="data-table"><thead><tr><th>Tập</th><th>Mốc</th><th>Lượt xem</th><th>Tương tác</th><th>Chia sẻ</th><th>Lưu</th><th>Follower</th><th>Xem TB</th><th>Hoàn thành</th><th></th></tr></thead><tbody>
        {data.episodes.map(ep=>{const s=latestSnap(ep);const r=s?ratesOf(s):null;
          return <tr key={ep.meta.episodeId}><td>{ep.meta.title}</td><td>{s?s.label:'—'}</td><td>{s?s.views.toLocaleString('vi-VN'):'—'}</td>
          <td>{r?pct(r.eng):'—'}</td><td>{r?pct(r.share):'—'}</td><td>{r?pct(r.save):'—'}</td><td>{r?pct(r.follow):'—'}</td>
          <td>{r?pct(r.watch):'—'}</td><td>{s?s.completionRate.toFixed(1)+'%':'—'}</td>
          <td>{confirm===ep.meta.episodeId?<button type="button" className="danger" onClick={()=>{setConfirm('');removeEpisode(ep.meta.episodeId);}}>Xác nhận xóa</button>:<button type="button" className="ghost danger" onClick={()=>setConfirm(ep.meta.episodeId)}>Xóa</button>}</td></tr>;})}
      </tbody></table>}
    </section>
    <section className="panel" style={{marginTop:16}}>
      <h3 style={{marginTop:0}}>Nhập snapshot (24h / 72h / 7 ngày)</h3>
      <div className="input-grid" style={{gridTemplateColumns:'1fr 1fr 1fr'}}>
        <label><span>Tập</span><select value={snapEpisode} onChange={e=>setSnapEpisode(e.target.value)}>
          <option value="">Chọn tập…</option>
          {data?.episodes.map(ep=><option key={ep.meta.episodeId} value={ep.meta.episodeId}>{ep.meta.title}</option>)}
        </select></label>
        <label><span>Mốc</span><select value={snapLabel} onChange={e=>setSnapLabel(e.target.value)}>
          <option value="24h">24 giờ</option><option value="72h">72 giờ</option><option value="7d">7 ngày</option>
        </select></label>
        <label><span>Ngày nhập</span><input type="date" value={snapAt} onChange={e=>setSnapAt(e.target.value)}/></label>
      </div>
      <div className="input-grid" style={{gridTemplateColumns:'repeat(5, 1fr)'}}>
        <label><span>Lượt xem</span><input type="number" min={0} value={views} onChange={e=>setViews(e.target.value)}/></label>
        <label><span>Thích</span><input type="number" min={0} value={likes} onChange={e=>setLikes(e.target.value)}/></label>
        <label><span>Bình luận</span><input type="number" min={0} value={comments} onChange={e=>setComments(e.target.value)}/></label>
        <label><span>Chia sẻ</span><input type="number" min={0} value={shares} onChange={e=>setShares(e.target.value)}/></label>
        <label><span>Lưu</span><input type="number" min={0} value={favorites} onChange={e=>setFavorites(e.target.value)}/></label>
        <label><span>Follower mới</span><input type="number" min={0} value={followers} onChange={e=>setFollowers(e.target.value)}/></label>
        <label><span>Xem TB (giây)</span><input type="number" min={0} step={0.1} value={avgWatch} onChange={e=>setAvgWatch(e.target.value)}/></label>
        <label><span>Hoàn thành (%)</span><input type="number" min={0} max={100} step={0.1} value={completion} onChange={e=>setCompletion(e.target.value)}/></label>
        <label><span>Thời lượng video (giây)</span><input type="number" min={1} value={dur} onChange={e=>setDur(e.target.value)}/></label>
        <label><span>Traffic tìm kiếm (nếu có)</span><input type="number" min={0} value={search} onChange={e=>setSearch(e.target.value)}/></label>
      </div>
      <div className="review-actions"><button type="button" className="primary" onClick={addSnapshot} disabled={!snapEpisode}>Lưu snapshot</button></div>
      {selectedEp&&selectedEp.snapshots.length>0&&<div style={{marginTop:12}}><h4>Snapshots đã nhập — {selectedEp.meta.title}</h4>
        <ul className="checkline">{selectedEp.snapshots.map(s=><li key={s.label}><strong>{s.label}</strong> · {s.at} · {s.views.toLocaleString('vi-VN')} lượt xem · hoàn thành {s.completionRate}% <button type="button" className="ghost danger" onClick={()=>removeSnapshot(s.episodeId,s.label)}>Xóa</button></li>)}</ul></div>}
    </section>
    {data&&data.summary.comparisons.some(c=>c.groups.length>0)&&<section className="panel" style={{marginTop:16}}>
      <h3 style={{marginTop:0}}>So sánh theo nhóm</h3>
      {data.summary.comparisons.filter(c=>c.groups.length>0).map(c=><div key={c.dimension}><h4>{dimensionNames[c.dimension]||c.dimension}</h4>
        <table className="data-table"><thead><tr><th>Nhóm</th><th>Tập</th><th>Lượt xem</th><th>Tương tác TB</th><th>Xem TB</th><th>Hoàn thành TB</th></tr></thead><tbody>
          {c.groups.map(g=><tr key={g.key}><td>{g.key}</td><td>{g.episodes}</td><td>{g.views.toLocaleString('vi-VN')}</td><td>{pct(g.avgEngagement)}</td><td>{pct(g.avgWatchPct)}</td><td>{pct(g.avgCompletion)}</td></tr>)}
        </tbody></table>
        {c.episodesWithoutData>0&&<p className="muted">{c.episodesWithoutData} tập chưa có số liệu nên không tính vào bảng này.</p>}
      </div>)}
    </section>}
    {data&&data.summary.suggestions.length>0&&<section className="panel" style={{marginTop:16}}>
      <h3 style={{marginTop:0}}>Gợi ý từ số liệu</h3>
      <ul className="checkline">{data.summary.suggestions.map((s,i)=><li key={i}><strong>{s.text}</strong><br/><small>{s.evidence}</small></li>)}</ul>
    </section>}
    {data&&<p className="callout" style={{marginTop:16}}>{data.summary.disclaimer}</p>}
  </>;
}

function App(){
  const [state,setState]=useState<Snapshot>();
  const [page,setPage]=useState<Page>('overview');
  const [selected,setSelected]=useState<Episode>();
  const [loading,setLoading]=useState('');
  const [busy,setBusy]=useState(false);
  const [createWizard,setCreateWizard]=useState(false);
  const [message,setMessage]=useState<{value:string;error:boolean}>();
  const refresh=async()=>setState(await api<Snapshot>('/api/state'));
  useEffect(()=>{
    let alive=true;
    const poll=()=>{void api<Snapshot>('/api/state').then(result=>{if(alive){setState(result);setLoading('');}}).catch(error=>{if(alive)setLoading(error.message);});};
    poll();const timer=setInterval(poll,2300);
    return ()=>{alive=false;clearInterval(timer);};
  },[]);
  useEffect(()=>{if(!message)return;const handle=setTimeout(()=>setMessage(undefined),message.error?10000:4500);return ()=>clearTimeout(handle);},[message]);
  const run:Run=async(task,success)=>{
    setBusy(true);setMessage(undefined);
    try{await task();await refresh();if(success)setMessage({value:success,error:false});}
    catch(error){setMessage({value:error instanceof Error?error.message:String(error),error:true});}
    finally{setBusy(false);}
  };
  const go=(target:Page|'import')=>{
    if(target==='import'){setCreateWizard(true);setPage('create');}
    else{setCreateWizard(false);setPage(target);}
    setSelected(undefined);window.scrollTo({top:0});};
  const open=(item:Episode)=>{setSelected(item);window.scrollTo({top:0});};
  const all=state?[...state.jobs.filter(j=>j.status==='completed').reverse(),...state.examples]:[];
  const shown=selected?(all.find(e=>e.id===selected.id)??selected):undefined;
  return <div className="shell">
    <aside className="sidebar">
      <button className="brand" onClick={()=>go('overview')} aria-label="Twist Factory, tổng quan"><span className="brand-mark"><Icon name="spark" size={24}/></span><span>TWIST<br/>FACTORY</span></button>
      <nav>{nav.map(([id,label,icon])=><button className={page===id?'current':''} key={id} aria-label={label} aria-current={page===id?'page':undefined} onClick={()=>go(id)}><Icon name={icon}/><span>{label}</span>{id==='queue'&&Boolean(state?.jobs.filter(j=>j.status==='queued'||active(j.status)).length)&&<i/>}</button>)}</nav>
      <div className="sidebar-foot"><span><i/> Studio cục bộ</span><small>TWIST FACTORY v0.1</small></div>
    </aside>
    <div className="workspace"><header className="topbar"><div><span>Studio</span><b>/</b>{shown?'Xem phim':nav.find(n=>n[0]===page)?.[1]}</div><span className="local"><i/> {loading?'Đang kết nối':'Trên máy này'}</span></header>
    <main>
      {!state?<div className="panel loading">{loading||'Đang tải Studio…'}</div>:shown?
      <Review key={shown.id} episode={shown} busy={busy} run={run} back={()=>setSelected(undefined)} go={go}/>:<>
      {page==='overview'&&<Overview state={state} go={go} open={open}/>}
      {page==='create'&&<Create state={state} run={run} go={go} busy={busy} wizardDefault={createWizard}/>}
      {page==='storyboard'&&<Storyboard run={run} go={go} busy={busy}/>}
      {page==='queue'&&<Queue state={state} run={run} open={open} busy={busy}/>}
      {page==='films'&&<><div className="heading"><div><h1>Phim của tôi</h1><p>Xem, duyệt và tải phim đã qua kiểm tra kỹ thuật.</p></div><button className="primary" onClick={()=>go('create')}><Icon name="plus"/> Tạo phim mới</button></div>{all.length?<div className="film-grid">{all.map(item=><FilmCard key={item.id} film={item} onOpen={()=>open(item)}/>)}</div>:<Empty>Chưa có phim hoàn thành.</Empty>}</>}
      {page==='library'&&<Library run={run} go={go} busy={busy}/>}
      {page==='audio'&&<AudioStudio state={state}/>}
      {page==='analytics'&&<AnalyticsPage state={state} run={run}/>}
      {page==='settings'&&<Settings state={state} run={run} go={go} busy={busy}/>}
      </>}
    </main></div>
    {message&&<div role={message.error?'alert':'status'} className={'toast '+(message.error?'bad':'')}><Icon name={message.error?'warning':'check'}/><span>{message.value}</span><button onClick={()=>setMessage(undefined)} aria-label="Đóng thông báo"><Icon name="close" size={17}/></button></div>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
