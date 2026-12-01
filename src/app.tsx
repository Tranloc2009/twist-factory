
import React,{useEffect,useState} from 'react';
import type {FormEvent,ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {themes,styles,subtitleStyles,profiles,shots,moves,actions,emotions} from './schema.ts';
import type {Film,Story} from './schema.ts';
import {castLibrary,locationsLibrary} from './assets.ts';
import type {Status} from './queue.ts';
import './style.css';

const nav=[['overview','Tổng quan','home'],['create','Tạo phim','spark'],['queue','Hàng đợi','list'],['films','Phim của tôi','film'],['library','Thư viện','grid'],['settings','Cài đặt','settings']] as const;
type Page=typeof nav[number][0];
type Episode={id:string;episodeId?:string;dir?:string;title?:string;genre?:string;language?:'vi'|'en';duration?:number;
  request:{preview:boolean};status:Status;stage?:Status;approved?:boolean;sample?:boolean;progress?:number;error?:string;logs?:{time:string;text:string}[]};
type Snapshot={paused:boolean;jobs:Episode[];examples:Episode[];bytes:number;
  settings:{model:string;language:'vi'|'en';outputDir:string;onboarded:boolean};
  health:{ai:{ready:boolean;detail:string;verified:boolean};renderer:{ready:boolean;browser:string|null};voice:{vi:string;en:string}}};
const labels:Record<Status,string>={queued:'Đang chờ',writing:'Đang viết',validating:'Kiểm tra kịch bản',storyboarding:'Lập phân cảnh',audio:'Tạo âm thanh',compiling:'Chốt timeline',rendering:'Đang dựng',quality:'Kiểm tra video',completed:'Hoàn thành',failed:'Lỗi',paused:'Tạm dừng',canceled:'Đã hủy',skipped:'Đã bỏ qua'};
const genreNames=['Bí ẩn','Kinh dị tâm lý','Khoa học viễn tưởng','Bí ẩn kinh dị','Tình cảm','Du hành thời gian','Bí ẩn học đường','Chuyện đô thị','Siêu nhiên','Trinh thám','Hài bất ngờ'];
const styleNames=['Cinematic Motion Comic','Dark Mystery','Stylized 2.5D','Colorful Cartoon'];
const subtitleNames=['Điện ảnh','Tối giản','Karaoke','Chữ đậm'];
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
    close:'m6 6 12 12M18 6 6 18',back:'M20 12H5m6 6-6-6 6-6',clock:'M12 4a8 8 0 1 0 .01 0z M12 7v6l4 2'
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]??paths.spark}/></svg>;
}
async function api<T>(path:string,value?:unknown):Promise<T>{
  const response=await fetch(path,value===undefined?undefined:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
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
function Overview({state,go,open}:{state:Snapshot;go:(page:Page)=>void;open:(e:Episode)=>void}){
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
        <SystemRow label="AI biên kịch" ok={state.health.ai.ready} detail={state.health.ai.ready?'Sẵn sàng':'Cần thiết lập'}/>
        <SystemRow label="Lồng tiếng" ok={Boolean(state.health.voice.vi)} detail={voiceDetail(state.health.voice.vi)}/>
        <SystemRow label="Bộ dựng" ok={state.health.renderer.ready} detail={state.health.renderer.ready?'Sẵn sàng':'Cần kiểm tra'}/>
        <div className="system-row"><span><Icon name="disk" size={15}/> Dung lượng phim</span><small>{size(state.bytes)}</small></div>
        <button type="button" className="link-btn" onClick={()=>go('settings')}>{state.settings.onboarded?'Mở cài đặt':'Thiết lập lần đầu'} <Icon name="arrow" size={16}/></button>
      </div>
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
function Create({state,run,go,busy}:{state:Snapshot;run:Run;go:(p:Page)=>void;busy:boolean}){
  const [mode,setMode]=useState('auto');
  const [language,setLanguage]=useState(state.settings.language);
  const [topic,setTopic]=useState('random');const [style,setStyle]=useState('cinematic');
  const [seconds,setSeconds]=useState('45');const [count,setCount]=useState('1');
  const [idea,setIdea]=useState('');const [script,setScript]=useState('');
  const [preview,setPreview]=useState(false);const [voice,setVoice]=useState('narrator');const [subtitleStyle,setSubtitle]=useState('cinematic');
  const [sceneId,setSceneId]=useState('');const [wav,setWav]=useState<File>();
  const [audioImports,setAudioImports]=useState<Record<string,string>>({});
  const [background,setBackground]=useState<File>();
  async function uploadBackground(file:File){
    const mime=file.name.toLowerCase().endsWith('.svg')?'image/svg+xml':'image/png';
    const upload=await fetch('/api/background',{method:'POST',headers:{'Content-Type':mime},body:file});
    const result=await upload.json();
    if(!upload.ok)throw Error(result.error);
    return result.id as string;
  }
  const aiMissing=mode!=='import'&&!state.health.ai.ready;
  const renderMissing=!state.health.renderer.ready;
  function submit(event:FormEvent){
    event.preventDefault();
    void run(async()=>{
      const useGenre=topic==='random'?themes[Math.floor(Math.random()*themes.length)]:topic;
      await api('/api/jobs',{mode,language,genre:useGenre,style,seconds:Number(seconds),count:mode==='import'?1:Number(count),idea,script,preview,voice,subtitleStyle,background:background?await uploadBackground(background):undefined,audioImports:mode==='import'?audioImports:{}});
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
    <div className="heading"><div><h1>Tạo phim mới</h1><p>Chọn cách bắt đầu. Studio tự dựng cảnh, lồng tiếng và xuất video.</p></div></div>
    <div className="create-layout">
      <form className="panel make" onSubmit={submit}>
        <div className="segmented" aria-label="Chế độ sản xuất">{[['auto','Tự động','spark'],['prompt','Từ ý tưởng','plus'],['import','Nhập kịch bản','film']].map(([id,name,icon])=>
          <button type="button" key={id} className={id===mode?'selected':''} onClick={()=>setMode(id)}><Icon name={icon} size={17}/>{name}</button>)}</div>
        {aiMissing&&<div className="callout"><Icon name="warning"/><div><b>Chưa có AI biên kịch đã kiểm tra</b><p>Thiết lập Ollama trong Cài đặt hoặc nhập kịch bản để sản xuất ngay.</p></div><button type="button" className="link-btn" onClick={()=>go('settings')}>Cài đặt</button></div>}
        {renderMissing&&<div className="callout"><Icon name="warning"/><span>Bộ dựng cần Chrome hoặc Edge và cài đặt Studio đầy đủ.</span></div>}
        <div className="input-grid">
          <SelectField label="Chủ đề" value={topic} onChange={setTopic} options={[{value:'random',label:'Ngẫu nhiên'},...opts(themes,genreNames)]}/>
          <SelectField label="Ngôn ngữ" value={language} onChange={value=>setLanguage(value as 'vi'|'en')} options={opts(['vi','en'],['Tiếng Việt','English'])}/>
          <SelectField label="Thời lượng mục tiêu" value={seconds} onChange={setSeconds} options={opts(['30','45','60'],['30 giây','45 giây','60 giây'])}/>
          <SelectField label="Phong cách hình ảnh" value={style} onChange={setStyle} options={opts(styles,styleNames)}/>
          {mode!=='import'&&<SelectField label="Số lượng phim" value={count} onChange={setCount} options={opts(['1','3','5','7'],['1 phim','3 phim','5 phim','7 phim'])}/>}
        </div>
        {mode==='import'?<div className="script-field"><Field label="Kịch bản, lời thoại hoặc JSON"><textarea rows={9} required value={script} onChange={event=>setScript(event.target.value)} placeholder={'Tiêu đề: ...\n\nViết mỗi cảnh trong một đoạn riêng. Thêm dòng trắng giữa các cảnh.'}/></Field>
          <button type="button" className="link-btn" onClick={()=>void run(async()=>navigator.clipboard.writeText((await api<{template:string}>('/api/prompt')).template),'Đã sao chép prompt tạo kịch bản JSON.')}>Sao chép prompt mẫu <Icon name="arrow" size={16}/></button></div>:
          <Field label={mode==='prompt'?'Ý tưởng':'Ý tưởng (không bắt buộc)'}><textarea rows={4} required={mode==='prompt'} value={idea} onChange={event=>setIdea(event.target.value)} placeholder="Một nam sinh nhận được tin nhắn từ chính mình vào ngày mai…"/></Field>}
        <details className="advanced"><summary>Cài đặt nâng cao</summary><div className="input-grid">
          <SelectField label="Kiểu phụ đề" value={subtitleStyle} onChange={setSubtitle} options={opts(subtitleStyles,subtitleNames)}/>
          <SelectField label="Giọng kể" value={voice} onChange={setVoice} options={opts(profiles,voiceNames)}/>
        </div><label className="checkline"><input type="checkbox" checked={preview} onChange={event=>setPreview(event.target.checked)}/> Dựng bản xem trước 540 × 960</label>
        <div className="audio-import"><Field label="Ảnh nền của bạn (không bắt buộc)"><input type="file" accept=".png,.svg,image/png,image/svg+xml" onChange={event=>setBackground(event.target.files?.[0])}/></Field><p>Studio dùng ảnh nền đã chọn cho các cảnh. Dùng PNG hoặc SVG tĩnh mà bạn có quyền sử dụng, tối đa 768 KB.</p></div>
        {mode==='import'&&<div className="audio-import"><h3>Giọng thu sẵn theo cảnh</h3><p>Nhập WAV PCM 16-bit mà bạn có quyền sử dụng. Kịch bản văn bản dùng mã scene-1, scene-2…</p>
          <div className="input-grid"><Field label="Mã cảnh"><input value={sceneId} onChange={event=>setSceneId(event.target.value)} placeholder="scene-1"/></Field>
            <Field label="Tệp WAV"><input type="file" accept=".wav,audio/wav" onChange={event=>setWav(event.target.files?.[0])}/></Field></div>
          <button className="secondary" type="button" disabled={!wav||busy} onClick={()=>void readAudio()}>Gắn WAV</button>
          {Object.keys(audioImports).map(key=><button type="button" className="secondary" key={key} onClick={()=>setAudioImports(current=>Object.fromEntries(Object.entries(current).filter(([id])=>id!==key)))} title="Bỏ WAV">{key} ×</button>)}</div>}
        </details>
        <button type="submit" className="primary produce" disabled={aiMissing||renderMissing||busy}><Icon name="spark"/> Bắt đầu sản xuất <Icon name="arrow" size={17}/></button>
      </form>
      <aside className="panel make-side"><div className="side-icon"><Icon name="film" size={26}/></div><h2>Phim dọc 9:16</h2><p>{preview?'540 × 960':'1080 × 1920'} · 30 hình/giây</p><hr/><h3>Tệp nhận được</h3><ul><li>Video MP4 có lồng tiếng và phụ đề</li><li>Thumbnail và phụ đề SRT</li><li>Kịch bản và danh sách cảnh</li><li>Báo cáo kiểm tra video</li></ul><div className="disk-info"><Icon name="disk" size={17}/><span title={state.settings.outputDir}>{state.settings.outputDir}</span></div></aside>
    </div>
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
function Library({run,go,busy}:{run:Run;go:(p:Page)=>void;busy:boolean}){
  const sample=(source:string,preview:boolean)=>run(async()=>{await api('/api/jobs',{mode:'sample',source,preview});go('queue');},'Đã xếp lịch dựng phim mẫu.');
  return <>
    <div className="heading"><div><h1>Thư viện</h1><p>Kịch bản mẫu và tài nguyên có sẵn trong Studio.</p></div></div>
    <div className="sample-grid">
      <article className="panel sample"><span className="side-icon"><Icon name="film"/></span><h2>Tin nhắn từ ngày mai</h2><p>Học đường · 6 cảnh · Tiếng Việt</p><button className="secondary" disabled={busy} onClick={()=>void sample('tomorrow',true)}>Dựng bản xem trước</button></article>
      <article className="panel sample"><span className="side-icon"><Icon name="film"/></span><h2>Phòng chờ chuyến số không</h2><p>Tình cảm · 5 cảnh · Tiếng Việt</p><button className="secondary" disabled={busy} onClick={()=>void sample('station',true)}>Dựng bản xem trước</button></article>
    </div>
    <h2 className="section-title">Nhân vật</h2><div className="library-grid">{Object.entries(castLibrary).map(([id,a])=><div className="panel library-item" key={id}><span style={{background:a.clothing}}/><div><h3>{a.name}</h3><small>{id}</small></div></div>)}</div>
    <h2 className="section-title">Bối cảnh</h2><div className="library-grid">{Object.entries(locationsLibrary).map(([id,a])=><div className="panel library-item" key={id}><span style={{background:a.accent}}/><div><h3>{a.name}</h3><small>{id}</small></div></div>)}</div>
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
  const [model,setModel]=useState(state.settings.model);
  const [language,setLanguage]=useState(state.settings.language);
  const [folder,setFolder]=useState(state.settings.outputDir);
  const save=()=>api('/api/settings',{model:model.trim(),language,outputDir:folder.trim(),onboarded:true});
  return <>
    <div className="heading"><div><h1>Cài đặt</h1><p>Kiểm tra máy, chọn ngôn ngữ và nơi lưu phim.</p></div></div>
    <div className="settings-grid">
      <section className="panel settings"><h2>AI biên kịch</h2>
        <SystemRow label="Ollama" ok={state.health.ai.ready} detail={state.health.ai.ready?'Đã kiểm tra':'Chưa kiểm tra'}/>
        <p>{state.health.ai.detail} Cài Ollama và tải một model nhỏ nếu bạn muốn dùng Tự động hoặc Từ ý tưởng.</p>
        <Field label="Tên model Ollama đã cài"><input value={model} onChange={event=>setModel(event.target.value)} placeholder="Ví dụ qwen2.5:3b"/></Field>
        <button className="secondary" disabled={busy||!model.trim()} onClick={()=>void run(async()=>{await save();const result=await api<{ready:boolean;detail:string}>('/api/ollama-check',{});if(!result.ready)throw Error(result.detail);},'Model Ollama đã trả lời thử.')}>Lưu và kiểm tra model</button>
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
function Review({episode,busy,run,back,go}:{episode:Episode;busy:boolean;run:Run;back:()=>void;go:(p:Page)=>void}){
  const [film,setFilm]=useState<Film>();
  const [report,setReport]=useState<{width:number;height:number;renderSeconds:number;spokenClips:number;cueCount:number}>();
  const [shot,setShot]=useState(0);
  const [voice,setVoice]=useState<Story['voice']>('narrator');
  const [preview,setPreview]=useState(episode.request.preview);
  const [playPreview,setPlayPreview]=useState(episode.request.preview);
  const [error,setError]=useState('');
  const [draft,setDraft]=useState<Story>();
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
    <div className="heading"><div><h1>{episode.title}</h1><p>{[genre(episode.genre),duration(episode.duration),episode.language==='vi'?'Tiếng Việt':'English',episode.approved?'Đã duyệt':null].filter(Boolean).join(' · ')}</p></div>
      <a className="primary" href={fileUrl(episode,source)+'?download'}><Icon name="download"/> Xuất MP4</a></div>
    <div className="review-layout">
      <section className="panel player"><video controls playsInline preload="metadata" src={fileUrl(episode,playPreview?'preview.mp4':source)} poster={fileUrl(episode,'thumbnail.png')}/></section>
      <section className="panel review-data">
        {error&&<p className="job-error">{error}</p>}
        <h2>Thông tin render</h2>
        <p>{report?report.width+' × '+report.height+' · '+report.renderSeconds.toFixed(1)+' giây dựng · '+report.spokenClips+' đoạn thoại · '+report.cueCount+' đoạn phụ đề':'Đang đọc báo cáo…'}</p>
        <div className="review-actions">
          {!episode.request.preview&&<button className="secondary" onClick={()=>setPlayPreview(value=>!value)}>{playPreview?'Xem Full HD':'Xem bản nhẹ'}</button>}
          {!episode.sample&&<button className="secondary" disabled={busy||episode.approved} onClick={()=>void run(()=>api('/api/jobs/'+episode.id+'/action',{action:'approve'}),'Đã duyệt phim.')}>Duyệt phim</button>}
          <button className="secondary" disabled={busy} onClick={()=>void run(()=>api('/api/jobs/'+episode.id+'/folder',{}))}>Mở thư mục</button>
          <a href={fileUrl(episode,'subtitles.srt')+'?download'} className="secondary">Phụ đề SRT</a>
          <a href={fileUrl(episode,'script.txt')+'?download'} className="secondary">Kịch bản</a>
          <a href={fileUrl(episode,'quality-report.json')+'?download'} className="secondary">Báo cáo</a>
        </div>
        {draft&&film&&<><h2>Cảnh và lời thoại</h2><div className="scene-picker">{film.shots.map((item,i)=><button type="button" key={item.id} className={i===shot?'selected':''} onClick={()=>setShot(i)}>{i+1} · {locationsLibrary[item.location].name}</button>)}</div>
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
  </>;
}
function App(){
  const [state,setState]=useState<Snapshot>();
  const [page,setPage]=useState<Page>('overview');
  const [selected,setSelected]=useState<Episode>();
  const [loading,setLoading]=useState('');
  const [busy,setBusy]=useState(false);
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
  const go=(target:Page)=>{setPage(target);setSelected(undefined);window.scrollTo({top:0});};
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
      {page==='create'&&<Create state={state} run={run} go={go} busy={busy}/>}
      {page==='queue'&&<Queue state={state} run={run} open={open} busy={busy}/>}
      {page==='films'&&<><div className="heading"><div><h1>Phim của tôi</h1><p>Xem, duyệt và tải phim đã qua kiểm tra kỹ thuật.</p></div><button className="primary" onClick={()=>go('create')}><Icon name="plus"/> Tạo phim mới</button></div>{all.length?<div className="film-grid">{all.map(item=><FilmCard key={item.id} film={item} onOpen={()=>open(item)}/>)}</div>:<Empty>Chưa có phim hoàn thành.</Empty>}</>}
      {page==='library'&&<Library run={run} go={go} busy={busy}/>}
      {page==='settings'&&<Settings state={state} run={run} go={go} busy={busy}/>}
      </>}
    </main></div>
    {message&&<div role={message.error?'alert':'status'} className={'toast '+(message.error?'bad':'')}><Icon name={message.error?'warning':'check'}/><span>{message.value}</span><button onClick={()=>setMessage(undefined)} aria-label="Đóng thông báo"><Icon name="close" size={17}/></button></div>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
