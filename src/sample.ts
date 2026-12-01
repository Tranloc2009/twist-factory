
import {access,mkdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {prepareAudio} from './audio.ts';
import {dataDir,defaultOutput,saveJson} from './io.ts';
import {station,tomorrow} from './examples.ts';
import {contactFrames,renderEpisode,savePackage,verifyMedia} from './render.ts';
import {runQualityControl} from './quality.ts';

const series=[
  {id:'episode-0001',story:tomorrow,preview:false},
  {id:'episode-0002',story:station,preview:true}
];
const smoke=process.argv.includes('--smoke');
const selected=process.argv.includes('--second')?series.slice(1):process.argv.includes('--first')?series.slice(0,1):series;
const controller=new AbortController();
process.once('SIGINT',()=>controller.abort());
for(const {id,story,preview} of selected){
  const dir=smoke?join(dataDir,'smoke'):join(defaultOutput,id);
  const onlyPreview=smoke||preview;
  if(!smoke&&!process.argv.includes('--replace')&&await access(join(dir,'quality-report.json')).then(()=>true,()=>false)){
    console.log(id+' đã có gói phim. Dùng --replace nếu muốn dựng lại đúng thư mục đó.');
    continue;
  }
  await mkdir(dir,{recursive:true});
  const begun=performance.now();
  const audio=await prepareAudio(story,dir,join(dataDir,'audio-cache'),{},()=>controller.signal.throwIfAborted());
  const film=smoke?{...audio.film,frames:60,shots:[{...audio.film.shots[0],frames:60,cues:audio.film.shots[0].cues.filter(c=>c.end<=60)}],story:{...story,scenes:[]}}:audio.film;
  console.log(story.title+' · '+(film.frames/30).toFixed(2)+' giây · '+audio.spokenClips+' WAV');
  if(process.argv.includes('--audio-only'))continue;
  const renderStart=performance.now();let last=-1;
  const file=await renderEpisode(film,dir,onlyPreview,pct=>{
    const step=Math.floor(pct/10);
    if(step>last){last=step;console.log(id+' · '+pct+'%');}
  },controller.signal);
  const renderSeconds=(performance.now()-renderStart)/1000;
  const technical=await verifyMedia(file,film,audio,onlyPreview,controller.signal);
  if(!smoke){
    await contactFrames(file,film,dir,controller.signal);
    await savePackage(film,dir,false);
  }
  const quality=await runQualityControl({file,film,audio,technical,
    framesDir:join(dir,'frames'),assetWarnings:[],preview:onlyPreview});
  await saveJson(join(dir,'quality-report.json'),{...quality,renderSeconds,totalSeconds:(performance.now()-begun)/1000});
  console.log(JSON.stringify({id,renderSeconds,...quality},null,2));
  if(!quality.pass)process.exitCode=1;
  else if(!smoke)await rm(join(dir,'mix.wav'),{force:true});
}
