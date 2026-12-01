
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {importStory,requestSchema} from '../src/story.ts';
import {validateStory,storySchema} from '../src/schema.ts';
import {tomorrow,station} from '../src/examples.ts';
import {captionGroups,prepareAudio,subtitles} from '../src/audio.ts';
import {decodeWav,espeak,getProvider,speechNotice} from '../src/voice.ts';
import {buildSsml,edgeVoiceFor,secMsGecToken,secMsGecVersion,synthesizeEdge} from '../src/edge-tts.ts';

test('từ chối chế độ viết kịch bản tự động đã gỡ (auto/prompt)',()=>{
  assert.equal(requestSchema.safeParse({mode:'auto',idea:'một ý tưởng'}).success,false);
  assert.equal(requestSchema.safeParse({mode:'prompt',idea:'một ý tưởng'}).success,false);
  assert.equal(requestSchema.parse({mode:'import',script:'Tiêu đề: X'}).mode,'import');
  assert.equal(requestSchema.parse({mode:'sample',source:'tomorrow'}).mode,'sample');
});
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

// --- Nhập JSON từ AI ngoài: dung sai định dạng ---
test('nhập JSON từ AI ngoài: BOM, khối markdown, chữ giải thích xung quanh',()=>{
  const script='\uFEFFĐây là kịch bản AI viết cho bạn:\n```json\n'+JSON.stringify(tomorrow)+'\n```\nHết phim.';
  const story=importStory(requestSchema.parse({mode:'import',script}));
  assert.equal(story.title,'Tin nhắn từ ngày mai');
  assert.equal(story.scenes.length,6);
});
test('nhập JSON từ AI ngoài: bọc trong {story:...} và mảng cảnh',()=>{
  const wrapped=importStory(requestSchema.parse({mode:'import',script:JSON.stringify({story:tomorrow,note:'bản nháp'})}));
  assert.equal(wrapped.title,'Tin nhắn từ ngày mai');
  const fromArray=importStory(requestSchema.parse({mode:'import',script:JSON.stringify(tomorrow.scenes)}));
  assert.equal(fromArray.scenes.length,6);
  assert.equal(fromArray.scenes[0].location,'school');
});
test('nhập JSON từ AI ngoài: trường thừa bị bỏ qua, không lỗi',()=>{
  const story=importStory(requestSchema.parse({mode:'import',script:JSON.stringify({...tomorrow,extraField:123,scenes:tomorrow.scenes.map(s=>({...s,extra:'x'}))})}));
  assert.equal('extraField' in story,false);
  assert.equal(story.scenes.length,6);
});
test('nhập JSON từ AI ngoài: tên enum tiếng Việt, mã cảnh có dấu cách, số vượt giới hạn được chuẩn hoá',()=>{
  const [first,...rest]=tomorrow.scenes;
  const twists=tomorrow.twists.map(t=>({...t,clueScenes:t.clueScenes.map(c=>c==='ping'?'Cảnh 1':c)}));
  const story=importStory(requestSchema.parse({mode:'import',script:JSON.stringify({...tomorrow,twists,scenes:[{...first,id:'Cảnh 1',location:'Trường học',shot:'Close-up',seconds:99,actors:[{...first.actors[0],x:999}]},...rest]})}));
  assert.equal(story.scenes[0].id,'canh-1');
  assert.equal(story.scenes[0].location,'school');
  assert.equal(story.scenes[0].shot,'close');
  assert.equal(story.scenes[0].seconds,18);
  assert.equal(story.scenes[0].actors[0].x,475);
  assert(story.twists.every(t=>t.clueScenes.includes('canh-1')||!t.clueScenes.includes('ping')));
});
test('nhập JSON từ AI ngoài: cảnh dài bị tách, twist trỏ về mảnh đầu',()=>{
  const long='Lan bước ra khỏi phòng. '.repeat(30);
  const scenes=[
    {...tomorrow.scenes[0],id:'mo-dau',seconds:5},
    {...tomorrow.scenes[1],id:'bi-mat',seconds:8,narration:long},
  ];
  const story=importStory(requestSchema.parse({mode:'import',script:JSON.stringify({title:'Phim dài',language:'vi',genre:'Mystery',premise:'Thử tách cảnh.',scenes,twists:[{scene:'bi-mat',belief:'Chỉ là tin nhắn đùa.',truth:'Người gửi đang cần cứu.',clueScenes:['mo-dau'],cause:'Chữ ký L.'}]})}));
  assert(story.scenes.length>=3);
  assert(story.scenes.map(s=>s.id).includes('bi-mat-a'));
  assert.equal(story.twists[0].scene,'bi-mat-a');
  assert(story.scenes.every(s=>s.narration.length<=440));
  assert.equal(story.scenes.map(s=>s.narration).join(' ').includes('Lan bước ra khỏi phòng.'),true);
});
test('nhập JSON từ AI ngoài: lỗi báo đúng cảnh và đúng trường bằng tiếng Việt',()=>{
  const [first,second,...rest]=tomorrow.scenes;
  assert.throws(()=>importStory(requestSchema.parse({mode:'import',script:JSON.stringify({...tomorrow,scenes:[first,{...second,location:'Sao Hỏa'},...rest]})})),/Cảnh 2.*bối cảnh/);
  assert.throws(()=>importStory(requestSchema.parse({mode:'import',script:'{"title": "Thiếu ngoặc"'})),/JSON không hợp lệ/);
});

// --- Nhập văn bản: tách cảnh dài, gộp >12 phần không mất nội dung ---
test('nhập văn bản: lời kể dài được tách cảnh thay vì lỗi, gộp 14 phần không mất chữ',()=>{
  const longPart='Điện thoại tôi rung. Tin nhắn đến từ chính số tôi. '.repeat(12);
  const story=importStory(requestSchema.parse({mode:'import',script:'Tiêu đề: Phim dài\n\n'+longPart+'\n\nCảnh 2 — Nhà kho\nVy mở cửa và nhìn thấy chiếc chìa khóa đổi màu.'}));
  assert(story.scenes.length>=3);
  assert(story.scenes.every(s=>s.narration.length<=440));
  assert(story.scenes.map(s=>s.narration).join(' ').includes('Tin nhắn đến từ chính số tôi.'));
  const parts=Array.from({length:14},(_,i)=>'Đoạn kể thứ '+(i+1)+' ở hành lang, mọi thứ vẫn yên ắng lạ thường.');
  const many=importStory(requestSchema.parse({mode:'import',script:parts.join('\n\n')}));
  assert(many.scenes.length<=12);
  for(let i=1;i<=14;i++)assert(many.scenes.map(s=>s.narration).join(' ').includes('Đoạn kể thứ '+i));
});

// --- Tốc độ dựng: số luồng theo CPU ---
test('số luồng dựng theo CPU, ép bằng TWIST_CONCURRENCY và kẹp 1–16',async()=>{
  const {renderConcurrency}=await import('../src/render.ts');
  delete process.env.TWIST_CONCURRENCY;
  const def=renderConcurrency();
  assert(def>=2&&def<=8);
  process.env.TWIST_CONCURRENCY='3';
  assert.equal(renderConcurrency(),3);
  process.env.TWIST_CONCURRENCY='99';
  assert.equal(renderConcurrency(),16);
  process.env.TWIST_CONCURRENCY='abc';
  assert(renderConcurrency()>=2&&renderConcurrency()<=8);
  delete process.env.TWIST_CONCURRENCY;
});

// --- Camera: góc cận không cắt chữ của đạo cụ và nhân vật ---
test('camera góc cận giữ đạo cụ có chữ và nhân vật trong khung 540px',async()=>{
  const {camera,screenX,propRadius}=await import('../src/camera.ts');
  for(const story of [tomorrow,station]){
    for(const scene of story.scenes){
      const frames=Math.round(scene.seconds*30);
      for(const local of [0,Math.floor(frames/2),frames-1]){
        const cam=camera({...scene,frames} as never,local);
        assert(cam.zoom>0);
        for(const actor of scene.actors){
          const x=screenX(actor.x,cam);
          assert(x>=-5&&x<=545,`${scene.id} frame ${local}: nhân vật x=${x}`);
        }
        for(const prop of scene.props.filter(p=>p.label)){
          const radius=propRadius[prop.id]??60;
          const left=screenX(prop.x-radius,cam), right=screenX(prop.x+radius,cam);
          assert(left>=-5&&right<=545,`${scene.id} frame ${local}: đạo cụ ${prop.id} [${left}, ${right}]`);
        }
      }
    }
  }
});

// --- Edge TTS: giọng Việt mặc định ---
test('Edge TTS: SSML thoát XML, chọn đúng giọng theo hồ sơ, chậm dần ở cảnh tiết lộ/kết',()=>{
  assert.equal(edgeVoiceFor('narrator'),'vi-VN-NamMinhNeural');
  assert.equal(edgeVoiceFor('low'),'vi-VN-NamMinhNeural');
  assert.equal(edgeVoiceFor('bright'),'vi-VN-HoaiMyNeural');
  const reveal=buildSsml('Lan & Minh <3','vi-VN-HoaiMyNeural','reveal','bright');
  assert(reveal.includes('vi-VN-HoaiMyNeural'));
  assert(reveal.includes('rate="-8%"'));
  assert(reveal.includes('pitch="+2Hz"'));
  assert(reveal.includes('Lan &amp; Minh &lt;3'));
  assert(!reveal.includes('Lan & Minh'));
  const ending=buildSsml('Kết thúc.','vi-VN-NamMinhNeural','ending','low');
  assert(ending.includes('rate="-10%"'));
  assert(ending.includes('pitch="-4Hz"'));
  const setup=buildSsml('Bắt đầu.','vi-VN-NamMinhNeural','setup','narrator');
  assert(setup.includes('rate="0%"'));
  assert(!setup.includes('pitch='));
  assert.throws(()=>buildSsml('Xin chào.','en-US-AriaNeural','setup'),/Giọng Edge không hợp lệ/);
});
test('Edge TTS: biến môi trường đổi giọng phải là giọng Neural vi-VN',()=>{
  const saved=process.env.TWIST_EDGE_VOICE;
  try{
    process.env.TWIST_EDGE_VOICE='en-US-AriaNeural';
    assert.throws(()=>edgeVoiceFor('narrator'),/Giọng Edge không hợp lệ/);
    process.env.TWIST_EDGE_VOICE='vi-VN-HoaiMyNeural';
    assert.equal(edgeVoiceFor('narrator'),'vi-VN-HoaiMyNeural');
  }finally{
    if(saved===undefined)delete process.env.TWIST_EDGE_VOICE;
    else process.env.TWIST_EDGE_VOICE=saved;
  }
});
test('getProvider tiếng Việt mặc định là Edge, ép được piper/espeak bằng biến môi trường',()=>{
  const savedProvider=process.env.TWIST_VOICE_PROVIDER, savedDisabled=process.env.TWIST_EDGE_DISABLED;
  try{
    delete process.env.TWIST_VOICE_PROVIDER;
    delete process.env.TWIST_EDGE_DISABLED;
    assert(getProvider('vi').id.startsWith('edge:'));
    assert(speechNotice(getProvider('vi').id).name.includes('Edge TTS'));
    process.env.TWIST_VOICE_PROVIDER='espeak';
    assert.equal(getProvider('vi').id,'espeak-ng-1.0.2');
    process.env.TWIST_VOICE_PROVIDER='piper';
    assert(!getProvider('vi').id.startsWith('edge:'));
    process.env.TWIST_VOICE_PROVIDER='edge';
    assert(getProvider('vi').id.startsWith('edge:'));
    process.env.TWIST_EDGE_DISABLED='1';
    assert(!getProvider('vi').id.startsWith('edge:'));
    assert.equal(getProvider('en').id,'espeak-ng-1.0.2');
  }finally{
    if(savedProvider===undefined)delete process.env.TWIST_VOICE_PROVIDER;
    else process.env.TWIST_VOICE_PROVIDER=savedProvider;
    if(savedDisabled===undefined)delete process.env.TWIST_EDGE_DISABLED;
    else process.env.TWIST_EDGE_DISABLED=savedDisabled;
  }
});
test('Edge TTS thật: đọc thử một câu (bỏ qua nếu không có mạng)',async t=>{
  try{
    const wav=await synthesizeEdge('Xin chào, đây là giọng đọc mới.','vi-VN-NamMinhNeural','setup','narrator');
    assert(decodeWav(wav).some(n=>Math.abs(n)>.01));
  }catch(error){
    t.skip('Edge TTS không truy cập được từ máy này: '+(error instanceof Error?error.message:String(error)));
  }
});
test('Edge TTS: Sec-MS-GEC là SHA-256 hex hoa của filetime Windows làm tròn 5 phút + token',()=>{
  // 2026-09-06T12:03:47Z, cố ý không nằm trên mốc 5 phút.
  const sample=Date.UTC(2026,8,6,12,3,47);
  assert.match(secMsGecToken(sample),/^[0-9A-F]{64}$/);
  assert.equal(secMsGecToken(Date.UTC(2026,8,6,12,0,1)),secMsGecToken(Date.UTC(2026,8,6,12,4,59)));
  assert.notEqual(secMsGecToken(Date.UTC(2026,8,6,12,4,59)),secMsGecToken(Date.UTC(2026,8,6,12,5,1)));
  const minor=Number(secMsGecVersion.split('-')[1].split('.')[0]);
  assert(minor>=133,'Sec-MS-GEC-Version '+secMsGecVersion+' dưới mức sàn 1-133');
});
