
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {importStory,requestSchema} from '../src/story.ts';
import {validateStory,storySchema} from '../src/schema.ts';
import {tomorrow,station} from '../src/examples.ts';
import {captionGroups,prepareAudio,subtitles} from '../src/audio.ts';
import {decodeWav,espeak} from '../src/voice.ts';

test('mỗi phim mẫu có hồ sơ cú twist và manh mối xuất hiện trước cảnh tiết lộ',()=>{
  for(const story of [tomorrow,station]){
    assert.equal(validateStory(story,true).twists.length,2);
    assert.throws(()=>validateStory({...story,twists:[{...story.twists[0],clueScenes:[story.twists[0].scene]},story.twists[1]]},true),/manh mối/);
  }
});
test('từ chối mã lạ trong phân cảnh và mã trùng',()=>{
  const [first,...rest]=tomorrow.scenes;
  assert.equal(storySchema.safeParse({...tomorrow,scenes:[{...first,location:'../office'},...rest]}).success,false);
  assert.equal(storySchema.safeParse({...tomorrow,scenes:[{...first,actors:[{...first.actors[0],action:'javascript:alert(1)'}]},...rest]}).success,false);
  assert.throws(()=>validateStory({...tomorrow,scenes:[first,first,...rest]}),/mã riêng/);
});
test('nhập kịch bản văn bản và lời thoại, giữ vai giữa cảnh',()=>{
  const request=requestSchema.parse({mode:'import',script:'Tiêu đề: Chiếc chìa khóa\n\nCảnh 1 — Bến xe\nVy: Em đã tìm thấy nó!\n\nCảnh 2 — Nhà kho\nVy: Ta mở cửa thôi.'});
  const story=importStory(request);
  assert.equal(story.title,'Chiếc chìa khóa');
  assert.deepEqual(story.scenes.map(s=>s.location),['station','warehouse']);
  assert.deepEqual(story.scenes.map(s=>s.dialogue[0].speaker),['student','student']);
});
test('tạo WAV tiếng Việt có tín hiệu, trộn và đồng bộ SRT',async()=>{
  const wav=await espeak.speak('Tôi đã nghe thấy tiếng cửa mở.', 'vi','narrator');
  assert(decodeWav(wav).some(n=>Math.abs(n)>.1));
  assert.throws(()=>decodeWav(Buffer.alloc(20)),/WAV/);
  const dir=await mkdtemp(join(tmpdir(),'twist-qa-'));
  try{
    const story=validateStory({...tomorrow,twists:[],scenes:tomorrow.scenes.slice(0,2).map(s=>({...s,seconds:1.5}))});
    const result=await prepareAudio(story,dir,join(dir,'cache'),{},()=>{});
    assert(result.film.shots[0].frames>45);
    assert(result.spokenClips>0);
    assert(result.peakDb<-.5);
    assert(result.film.shots.every(s=>s.cues.every(c=>c.end<=s.start+s.frames&&c.start>=s.start)));
    assert((await readFile(join(dir,'mix.wav'))).includes(Buffer.from('WAVE')));
    assert(subtitles(result.film).includes('Điện thoại tôi rung.'));
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('phụ đề giữ nguyên dấu và tối đa hai dòng cho một cue',()=>{
  const original='Đừng xuống cầu thang. Người gửi ký chữ L. Họ gửi cả ảnh chiếc ốp nứt của tôi. Tôi đọc đi đọc lại, lần nào cũng giống nhau.';
  const groups=captionGroups(original);
  assert(groups.every(g=>g.split('\n').length<=2&&g.split('\n').every(line=>line.length<=32)));
  assert.equal(groups.join(' ').replace(/\n/g,' '),original);
});
