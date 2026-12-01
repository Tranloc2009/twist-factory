import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {deflateSync} from 'node:zlib';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {tomorrow} from '../src/examples.ts';
import {fps} from '../src/schema.ts';
import type {Cue,Film} from '../src/schema.ts';
import {createManifest,validateManifest} from '../src/manifest.ts';
import {TIKTOK_PROFILES,buildAssetLicenses,checkTikTokProfile,generateMetadata,hashtagify,pickCoverFrameSeconds} from '../src/export.ts';
import {buildContactSheet,buildCover,crfForQuality,findDrawtextFfmpeg,savePackage} from '../src/render.ts';
import {probePng} from '../src/library.ts';

const totalSec=tomorrow.scenes.reduce((n,s)=>n+s.seconds,0);

test('4 hồ sơ TikTok có tham số đúng spec',()=>{
  assert.deepEqual([TIKTOK_PROFILES['tiktok-discovery'].minSec,TIKTOK_PROFILES['tiktok-discovery'].maxSec],[30,60]);
  assert.deepEqual([TIKTOK_PROFILES['tiktok-story'].minSec,TIKTOK_PROFILES['tiktok-story'].maxSec],[65,90]);
  assert.deepEqual([TIKTOK_PROFILES['creator-rewards'].minSec,TIKTOK_PROFILES['creator-rewards'].maxSec],[65,120]);
  assert.deepEqual([TIKTOK_PROFILES['serialized'].minSec,TIKTOK_PROFILES['serialized'].maxSec],[60,120]);
  assert.equal(TIKTOK_PROFILES['serialized'].needsSeries,true);
  assert.equal(TIKTOK_PROFILES['serialized'].needsCliffhanger,true);
  assert.ok((TIKTOK_PROFILES['creator-rewards'].rewardsNote??'').includes('không cam kết'));
});

test('kiểm tra hồ sơ: phim mẫu đạt Discovery, thiếu thời lượng cho Story',()=>{
  const discovery=checkTikTokProfile(tomorrow,totalSec,'tiktok-discovery');
  assert.equal(discovery.pass,true);
  assert.deepEqual(discovery.warnings,[]);
  const story=checkTikTokProfile(tomorrow,totalSec,'tiktok-story');
  assert.equal(story.pass,false);
  assert.match(story.warnings.join(' '),/ngắn hơn/);
  const rewards=checkTikTokProfile(tomorrow,totalSec,'creator-rewards');
  assert.equal(rewards.pass,false);
  assert.match(rewards.warnings.join(' '),/ngắn hơn/);
});

test('kiểm tra hồ sơ: thiếu hook, thiếu kết, thiếu twist đều cảnh báo rõ',()=>{
  const noHook={...tomorrow,scenes:[{...tomorrow.scenes[0],beat:'setup' as const},...tomorrow.scenes.slice(1)]};
  assert.match(checkTikTokProfile(noHook,totalSec,'tiktok-discovery').warnings.join(' '),/hook/);
  const noEnding={...tomorrow,scenes:[...tomorrow.scenes.slice(0,-1),{...tomorrow.scenes.at(-1)!,beat:'reveal' as const}]};
  assert.match(checkTikTokProfile(noEnding,totalSec,'tiktok-discovery').warnings.join(' '),/kết/);
  const noTwists={...tomorrow,twists:[]};
  assert.match(checkTikTokProfile(noTwists,totalSec,'tiktok-discovery').warnings.join(' '),/ít nhất 2 cú twist/);
  const tooLong=checkTikTokProfile(tomorrow,61,'tiktok-discovery');
  assert.match(tooLong.warnings.join(' '),/vượt hồ sơ/);
});

test('kiểm tra hồ sơ serialized: cần tên series, cliffhanger ở cuối phim mẫu',()=>{
  const noSeries=checkTikTokProfile(tomorrow,totalSec,'serialized');
  assert.equal(noSeries.pass,false);
  assert.match(noSeries.warnings.join(' '),/tên series/);
  // Phim mẫu có twist 'rescue' trong 2 cảnh cuối nên có cliffhanger.
  // Phim mẫu dài 49,5 giây nên chưa đạt tối thiểu 60 giây của Serialized —
  // kiểm tra pass với độ dài 65 giây (phim thật đủ dài).
  const withSeries=checkTikTokProfile(tomorrow,65,'serialized',{seriesName:'Tin Nhắn Từ Ngày Mai'});
  assert.equal(withSeries.pass,true);
  const noCliff={...tomorrow,twists:[tomorrow.twists[0]]};
  const checked=checkTikTokProfile(noCliff,totalSec,'serialized',{seriesName:'X'});
  assert.match(checked.warnings.join(' '),/cliffhanger/);
});

test('kiểm tra hồ sơ creator-rewards: cảnh thừa và slideshow bị bắt',()=>{
  const filler={...tomorrow,scenes:[...tomorrow.scenes,{...tomorrow.scenes[0],id:'filler',narration:'',dialogue:[],props:[],actors:[{...tomorrow.scenes[0].actors[0],action:'idle' as const}]}]};
  const checked=checkTikTokProfile(filler,totalSec+5,'creator-rewards');
  assert.match(checked.warnings.join(' '),/cảnh thừa/);
  const onePlace={...tomorrow,scenes:tomorrow.scenes.map(s=>({...s,location:'school' as const}))};
  assert.match(checkTikTokProfile(onePlace,totalSec,'creator-rewards').warnings.join(' '),/1 bối cảnh/);
});

test('metadata: 3 tiêu đề, caption, hashtag, nhắc công bố AI, không claim đủ điều kiện',()=>{
  const meta=generateMetadata(tomorrow,{profile:'serialized',seriesName:'Tin Nhắn Từ Ngày Mai',episodeNumber:2});
  assert.equal(meta.titles.length,3);
  assert.equal(meta.titles[0],tomorrow.title);
  assert.ok(meta.caption.includes(tomorrow.title));
  assert.ok(meta.caption.includes('Tập 2'));
  assert.ok(meta.hashtags.length>=4&&meta.hashtags.length<=10);
  assert.equal(new Set(meta.hashtags).size,meta.hashtags.length);
  assert.ok(meta.hashtags.some(h=>h.toLowerCase().includes('tinnhan')));
  assert.match(meta.aiDisclosure,/khai báo nội dung do AI/);
  assert.match(meta.summary,/6 cảnh/);
  assert.match(meta.summary,/2 cú twist/);
  assert.equal(meta.rewardsNote,undefined);
  const rewardsMeta=generateMetadata(tomorrow,{profile:'creator-rewards'});
  assert.ok((rewardsMeta.rewardsNote??'').includes('không cam kết'));
  assert.doesNotMatch(JSON.stringify(rewardsMeta),/đủ điều kiện Creator Rewards/);
  assert.equal(hashtagify('Bí Ẩn Học Đường'),'BiAnHocDuong');
});

test('manifest Phase G: fps 60 chỉ dùng với chất lượng cao; manifest cũ vẫn đọc được',()=>{
  assert.throws(()=>createManifest(tomorrow,{fps:60,quality:'standard'}),/60fps/);
  assert.equal(createManifest(tomorrow,{fps:60,quality:'high'}).render.fps,60);
  assert.equal(createManifest(tomorrow).render.fps,30);
  assert.equal(createManifest(tomorrow).series.name,'');
  assert.equal(createManifest(tomorrow,{series:{name:'S',season:2,episode:3}}).series.episode,3);
  const old={
    manifestVersion:1,projectId:'123e4567-e89b-12d3-a456-426614174000',title:tomorrow.title,
    createdAt:'2026-12-01T00:00:00.000Z',updatedAt:'2026-12-01T00:00:00.000Z',
    storyHash:'a'.repeat(64),storyTitle:tomorrow.title,
    render:{profile:'tiktok-discovery',quality:'standard',subtitleStyle:'cinematic',voice:'narrator',language:'vi',targetSeconds:45},
    scenes:[{sceneId:'ping'}],assets:[],
  };
  const parsed=validateManifest(old);
  assert.equal(parsed.render.fps,30);
  assert.equal(parsed.series.name,'');
  assert.equal(parsed.cover.position,'bottom');
});

test('chọn khung cover: giữa cảnh twist cuối',()=>{
  const film=filmFromStory(tomorrow);
  const at=pickCoverFrameSeconds(film);
  const rescue=film.shots.find(s=>s.id==='rescue')!;
  assert.ok(at>rescue.start/fps&&at<(rescue.start+rescue.frames)/fps);
});

function filmFromStory(story:typeof tomorrow):Film{
  let start=0;
  const shots=story.scenes.map(s=>{
    const frames=Math.round(s.seconds*fps);
    const cues:Cue[]=[{start,end:start+frames,text:s.narration||s.dialogue[0]?.text||''}];
    const shot={...s,start,frames,cues};
    start+=frames;
    return shot;
  });
  return {story,shots,frames:start};
}

test('gói xuất đầy đủ: script.md, story.json, manifest, caption, hashtag, giấy phép per-scene, render-info',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'twist-export-'));
  try{
    const asset={id:'11111111-1111-4111-8111-111111111111',name:'nen-truong.png',category:'background' as const,
      fileType:'png',size:1234,sha256:'b'.repeat(64),source:'import' as const,license:'CC0',commercialUse:'yes' as const,tags:[]};
    const manifest=createManifest(tomorrow,{profile:'tiktok-discovery',series:{name:'Tin Nhắn Từ Ngày Mai',episode:2},
      assets:[asset],
      scenes:tomorrow.scenes.map(s=>({sceneId:s.id,backgroundAsset:s.id==='ping'?asset.id:'',characterAssets:[],notes:''}))});
    const film=filmFromStory(tomorrow);
    const check=checkTikTokProfile(tomorrow,totalSec,'tiktok-discovery');
    await savePackage(film,dir,false,{manifest,profileCheck:check,
      renderInfo:{width:1080,height:1920,fps:30,codec:'h264',profile:'tiktok-discovery',durationSec:totalSec,renderSeconds:1.5,totalSeconds:2}});
    const names=await readdir(dir);
    for(const name of ['subtitles.srt','subtitles.vtt','script.txt','script.md','story.json','production-manifest.json',
      'tiktok-caption.txt','hashtags.txt','asset-licenses.json','render-info.json','storyboard.json','metadata.json','licenses.json'])assert.ok(names.includes(name),'thiếu '+name);
    const md=await readFile(join(dir,'script.md'),'utf8');
    assert.ok(md.includes('# '+tomorrow.title));
    assert.ok(md.includes('## Cảnh 1'));
    const savedStory=JSON.parse(await readFile(join(dir,'story.json'),'utf8'));
    assert.equal(savedStory.title,tomorrow.title);
    const savedManifest=JSON.parse(await readFile(join(dir,'production-manifest.json'),'utf8'));
    assert.equal(savedManifest.series.name,'Tin Nhắn Từ Ngày Mai');
    const caption=await readFile(join(dir,'tiktok-caption.txt'),'utf8');
    assert.ok(caption.includes(tomorrow.title));
    assert.ok(caption.includes('#PhimHoatHinh'));
    const tags=(await readFile(join(dir,'hashtags.txt'),'utf8')).trim().split('\n');
    assert.ok(tags.every(t=>t.startsWith('#')));
    const licenses=JSON.parse(await readFile(join(dir,'asset-licenses.json'),'utf8'));
    const pingScene=licenses.scenes.find((s:{sceneId:string})=>s.sceneId==='ping');
    assert.equal(pingScene.assets[0].name,'nen-truong.png');
    assert.equal(pingScene.assets[0].license,'CC0');
    assert.equal(pingScene.assets[0].commercialUse,'yes');
    const info=JSON.parse(await readFile(join(dir,'render-info.json'),'utf8'));
    assert.equal(info.codec,'h264');
    assert.equal(info.fps,30);
    const metadata=JSON.parse(await readFile(join(dir,'metadata.json'),'utf8'));
    assert.equal(metadata.profile,'tiktok-discovery');
    assert.equal(metadata.series.episode,2);
    assert.match(metadata.aiDisclosure,/khai báo nội dung do AI/);
    assert.equal(metadata.profileCheck.pass,true);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('giấy phép asset: không manifest thì chỉ liệt kê âm thanh + ghi rõ giới hạn',()=>{
  const film=filmFromStory(tomorrow);
  film.audioLicenses=[{name:'nhac.wav',license:'CC-BY',source:'import'}];
  const licenses=buildAssetLicenses(undefined,film);
  assert.deepEqual(licenses.scenes,[]);
  assert.equal(licenses.audio[0].name,'nhac.wav');
  assert.match(licenses.note,/Không có production manifest/);
});

test('crf theo chất lượng: preview 23, chuẩn 19, cao 17',()=>{
  assert.equal(crfForQuality('preview',true),23);
  assert.equal(crfForQuality('standard',false),19);
  assert.equal(crfForQuality('high',false),17);
  assert.equal(crfForQuality('high',true),23);
});

// --- PNG fixture thuần Node (không cần ffmpeg hệ thống) -----------------------
const CRC_TABLE:Uint32Array=(()=>{
  const table=new Uint32Array(256);
  for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;table[n]=c>>>0;}
  return table;
})();
function crc32(buffer:Buffer):number{
  let crc=0xffffffff;
  for(const byte of buffer)crc=CRC_TABLE[(crc^byte)&0xff]^(crc>>>8);
  return (crc^0xffffffff)>>>0;
}
function pngChunk(type:string,data:Buffer):Buffer{
  const length=Buffer.alloc(4);length.writeUInt32BE(data.length);
  const typeBuf=Buffer.from(type,'ascii');
  const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(Buffer.concat([typeBuf,data])));
  return Buffer.concat([length,typeBuf,data,crc]);
}
function solidPng(width:number,height:number,r:number,g:number,b:number):Buffer{
  const ihdr=Buffer.alloc(13);
  ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);
  ihdr[8]=8;ihdr[9]=2;ihdr[10]=0;ihdr[11]=0;ihdr[12]=0;
  const row=Buffer.alloc(1+width*3);
  for(let x=0;x<width;x++){row[1+x*3]=r;row[1+x*3+1]=g;row[1+x*3+2]=b;}
  const raw=Buffer.concat(Array.from({length:height},()=>row));
  const idat=deflateSync(raw);
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),pngChunk('IHDR',ihdr),pngChunk('IDAT',idat),pngChunk('IEND',Buffer.alloc(0))]);
}

test('contact sheet: ghép 5 khung 270×480 thành lưới 3×2',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'twist-sheet-'));
  try{
    const framesDir=join(dir,'frames');
    const {mkdir}=await import('node:fs/promises');
    await mkdir(framesDir,{recursive:true});
    const colors=[[200,40,40],[40,200,40],[40,40,200],[200,200,40],[40,200,200]];
    for(let i=0;i<5;i++)await writeFile(join(framesDir,'shot-'+i+'.png'),solidPng(540,960,...colors[i] as [number,number,number]));
    const warning=await buildContactSheet(dir);
    assert.equal(warning,null);
    const sheet=await readFile(join(dir,'contact-sheet.png'));
    const info=probePng(sheet);
    assert.equal(info.width,810);
    assert.equal(info.height,960);
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('contact sheet: không có khung thì trả cảnh báo, không throw',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'twist-sheet-empty-'));
  try{
    const warning=await buildContactSheet(dir);
    assert.match(warning??'',/Không có khung/);
  }finally{await rm(dir,{recursive:true,force:true});}
});

// --- Cover: video fixture tạo bằng ffmpeg đi kèm (PNG tĩnh → libx264) -------
async function makeFixtureMp4(outFile:string):Promise<void>{
  const dir=outFile.slice(0,outFile.lastIndexOf('/'));
  const frame=join(dir,'fixture-frame.png');
  await writeFile(frame,solidPng(1080,1920,40,80,160));
  const ffmpeg=join(process.cwd(),'node_modules','@remotion','compositor-linux-x64-gnu','ffmpeg');
  await new Promise<void>((resolve,reject)=>{
    const child=spawn(ffmpeg,['-hide_banner','-loglevel','error','-y','-loop','1','-i',frame,'-t','1','-r','10','-c:v','libx264','-pix_fmt','yuv420p',outFile]);
    child.once('error',reject);
    child.once('close',code=>code===0?resolve():reject(Error('ffmpeg fixture '+code)));
  });
}

test('cover: trích khung 1080×1920, không chữ khi không có tiêu đề',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'twist-cover-'));
  try{
    const video=join(dir,'test.mp4');
    await makeFixtureMp4(video);
    const out=join(dir,'cover.png');
    const result=await buildCover({videoFile:video,outFile:out,frameSeconds:0.5});
    assert.equal(result.withTitle,false);
    const info=probePng(await readFile(out));
    assert.equal(info.width,1080);
    assert.equal(info.height,1920);
  }finally{await rm(dir,{recursive:true,force:true});}
});

const drawtextFfmpeg=await findDrawtextFfmpeg();
test('cover: có chữ khi có ffmpeg đầy đủ (drawtext)',{skip:!drawtextFfmpeg},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'twist-cover-text-'));
  try{
    const video=join(dir,'test.mp4');
    await makeFixtureMp4(video);
    const out=join(dir,'cover.png');
    const result=await buildCover({videoFile:video,outFile:out,frameSeconds:0.5,title:'Tin Nhắn Từ Ngày Mai',position:'bottom'});
    assert.equal(result.withTitle,true);
    const info=probePng(await readFile(out));
    assert.equal(info.width,1080);
    assert.equal(info.height,1920);
  }finally{await rm(dir,{recursive:true,force:true});}
});
