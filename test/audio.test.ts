import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareAudio, subtitlesVtt} from '../src/audio.ts';
import {validateStory} from '../src/schema.ts';
import {tomorrow} from '../src/examples.ts';
import {
  SFX_CATALOG, applyFades, crossfade, defaultAudioConfig, detectSilence,
  duckingGain, loopAudio, measureAudio, normalizeToPeak, suggestSfx, trackOfSound,
} from '../src/mixer.ts';
import {
  SUBTITLE_PRESETS, applySubtitleEdits, checkSubtitleCues, subtitleBox,
  subtitleSafeZoneWarnings, toSrt, toVtt, wordTimings, wrapSubtitle,
} from '../src/subtitles.ts';
import {createManifest, validateManifest} from '../src/manifest.ts';
import {characterVoiceMap} from '../src/characters.ts';
import type {Character} from '../src/characters.ts';

// --- Mixer thuần: fade / crossfade / loop / ducking / đo lường ---
test('mixer: fade in/out bắt đầu và kết thúc ở 0', () => {
  const samples = new Float32Array(22050).fill(1);
  const faded = applyFades(samples, 0.1, 0.1);
  assert.equal(faded[0], 0);
  assert.ok(faded[1102] > 0.4 && faded[1102] < 0.6);
  assert.ok(Math.abs(faded[22049]) < 0.001);
  assert.equal(faded[11025], 1);
});
test('mixer: crossfade nối tiếp, độ dài = a + b − cross, giữa mối nối trộn đều', () => {
  const a = new Float32Array(1000).fill(1);
  const b = new Float32Array(1000).fill(0);
  const out = crossfade(a, b, 0.01, 1000); // cross 10 mẫu
  assert.equal(out.length, 1990);
  assert.equal(out[0], 1);
  assert.equal(out[1989], 0);
  // Giữa mối nối: equal-power, a mờ dần còn ~0.64 ở giữa.
  const mid = out[995];
  assert.ok(mid > 0.6 && mid < 0.8);
  const before = out[985]; // còn trong phần a thuần
  assert.equal(before, 1);
});
test('mixer: loop nhạc crossfade ở mối nối, phủ đủ độ dài', () => {
  const loop = new Float32Array(100).fill(0.5);
  const out = loopAudio(loop, 250, 0.01, 1000);
  assert.equal(out.length, 250);
  // Equal-power crossfade: hai tín hiệu giống nhau cộng hưởng ở mối nối
  // (tối đa 0.5×√2 ≈ 0.71), không vượt quá; ngoài mối nối vẫn 0.5.
  assert.ok(out.every(v => v >= 0.49 && v <= 0.72));
  assert.equal(out[0], 0.5);
  assert.equal(out[249], 0.5);
});
test('mixer: ducking giảm nhạc khi có giọng, trở lại khi hết giọng', () => {
  const sr = 1000;
  const active = new Uint8Array(1000);
  active.fill(1, 200, 600); // giọng từ 0.2s đến 0.6s
  const gain = duckingGain(active, 0.74, 0.02, 0.02, sr);
  assert.equal(gain[0], 1);
  assert.ok(gain[300] < 0.3, 'giữa đoạn thoại nhạc phải giảm còn ~0.26, được ' + gain[300]);
  assert.ok(gain[999] > 0.99, 'hết thoại nhạc phải trở lại 1, được ' + gain[999]);
});
test('mixer: đo peak/RMS/clipping/silence trên buffer đã biết', () => {
  const samples = new Float32Array(22050);
  samples.fill(0.5, 0, 11025); // nửa đầu 0.5, nửa sau im lặng
  samples[100] = 1.0; // 1 mẫu chạm ngưỡng
  const m = measureAudio(samples);
  assert.equal(m.peak, 1);
  assert.ok(m.peakDb > -0.01 && m.peakDb < 0.01);
  assert.ok(m.rmsDb < -8.5 && m.rmsDb > -9.5, 'RMS của nửa 0.5 + nửa 0 phải ≈ −9 dB, được ' + m.rmsDb);
  assert.equal(m.clippedSamples, 1);
  assert.ok(Math.abs(m.silenceRatio - 0.5) < 0.01);
  const regions = detectSilence(samples, 0.1);
  assert.equal(regions.length, 1);
  assert.ok(regions[0].startSec > 0.4 && regions[0].startSec < 0.6);
});
test('mixer: chuẩn hoá đỉnh về 0.87 khi vượt, không tăng âm khi đã nhỏ', () => {
  const loud = new Float32Array([0.2, -1.2, 0.1]);
  const {gain} = normalizeToPeak(loud, 0.87);
  assert.ok(Math.abs(gain - 0.87 / 1.2) < 0.001);
  assert.ok(Math.abs(Math.max(...loud.map(Math.abs)) - 0.87) < 0.001);
  const quiet = new Float32Array([0.2, -0.4, 0.1]);
  assert.equal(normalizeToPeak(quiet, 0.87).gain, 1);
  assert.ok(Math.abs(quiet[1] + 0.4) < 0.001); // Float32 lưu -0.4 xấp xỉ
});

// --- Thư viện SFX: danh mục + gợi ý theo dữ liệu cảnh ---
test('sfx: mọi mục trong danh mục đều có âm tổng hợp hợp lệ', () => {
  assert.ok(SFX_CATALOG.length >= 12);
  for (const entry of SFX_CATALOG) {
    assert.ok(entry.sound, entry.id + ' phải có âm thanh');
    assert.ok(['step', 'door', 'knock', 'ping', 'rain', 'wind', 'heart', 'rise', 'impact', 'room', 'elevator', 'cut', 'mechanical'].includes(entry.sound!));
  }
  assert.equal(trackOfSound('rain'), 'ambience');
  assert.equal(trackOfSound('step'), 'sfx');
  assert.equal(trackOfSound('room'), 'ambience');
});
test('sfx: gợi ý đúng từ dữ liệu cảnh, không bịa khi không có dữ liệu', () => {
  const scene = {...tomorrow.scenes[0]};
  const withPhone = suggestSfx({...scene, props: [{id: 'phone', x: 200, y: 300}]});
  assert.ok(withPhone.some(s => s.entry.id === 'phone-notification'));
  const rainy = suggestSfx({...scene, weather: 'rain', props: []});
  assert.ok(rainy.some(s => s.entry.id === 'rain'));
  const plain = suggestSfx({...scene, props: [], weather: 'clear', beat: 'setup', location: 'apartment', actors: [{...scene.actors[0], action: 'idle'}]});
  assert.equal(plain.length, 0);
});

// --- Phụ đề: wrap, SRT/VTT, tô từ, kiểm tra, sửa tay, safe-zone ---
test('phụ đề: wrap tối đa 2 dòng, mỗi dòng ≤ 32 ký tự, báo tràn', () => {
  const short = wrapSubtitle('Điện thoại tôi rung.');
  assert.deepEqual(short.lines, ['Điện thoại tôi rung.']);
  assert.equal(short.overflow, false);
  const long = wrapSubtitle('Đừng xuống cầu thang. Người gửi ký chữ L. Họ gửi cả ảnh chiếc ốp nứt của tôi. Tôi đọc đi đọc lại, lần nào cũng giống nhau.');
  assert.equal(long.overflow, true);
  assert.ok(long.lines.every(l => l.length <= 32));
});
test('phụ đề: SRT giữ định dạng cũ, VTT có header và dấu chấm', () => {
  const cues = [{start: 0, end: 30, text: 'Dòng một'}, {start: 30, end: 60, text: 'Dòng hai\nDòng ba'}];
  const srt = toSrt(cues);
  assert.ok(srt.startsWith('1\r\n00:00:00,000 --> 00:00:01,000\r\nDòng một'));
  const vtt = toVtt(cues);
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.ok(vtt.includes('00:00:00.000 --> 00:00:01.000'));
  assert.ok(vtt.includes('Dòng hai\nDòng ba'));
});
test('phụ đề: tô từ theo tỉ lệ, ghi rõ là ước lượng', () => {
  const timings = wordTimings({start: 0, end: 90, text: 'Tin nhắn đến'});
  assert.equal(timings.length, 3);
  assert.equal(timings[0].estimated, true);
  assert.ok(timings[0].start === 0 && timings[0].end > 0 && timings[2].end === 90);
  assert.ok(timings[0].end <= timings[1].start + 1);
});
test('phụ đề: kiểm tra cue chồng lấn, ngoài cảnh, tràn dòng', () => {
  const warnings = checkSubtitleCues([
    {start: 0, end: 30, text: 'Ok'},
    {start: 20, end: 50, text: 'Chồng lấn'},
    {start: 200, end: 300, text: 'Ngoài cảnh'},
    {start: 60, end: 90, text: 'Một câu rất dài vượt quá hai dòng khi ngắt ở ba mươi hai ký tự mỗi dòng, chắc chắn tràn.'},
  ], 0, 150, 'canh-1');
  assert.ok(warnings.some(w => w.includes('chồng lấn')));
  assert.ok(warnings.some(w => w.includes('ngoài giới hạn')));
  assert.ok(warnings.some(w => w.includes('quá 2 dòng')));
});
test('phụ đề: sửa tay đổi text và dời thời gian, sai thì bỏ qua có cảnh báo', () => {
  const cues = [{start: 10, end: 40, text: 'Cũ'}, {start: 50, end: 80, text: 'Giữ nguyên'}];
  const ok = applySubtitleEdits(cues, 0, 150, [{sceneId: 'canh-1', cueIndex: 0, text: 'Mới', startSec: 0.5, endSec: 1.2}], 'canh-1');
  assert.equal(ok.cues[0].text, 'Mới');
  assert.equal(ok.cues[0].start, 15);
  assert.equal(ok.cues[0].end, 36);
  assert.equal(ok.cues[1].text, 'Giữ nguyên');
  assert.equal(ok.warnings.length, 0);
  const bad = applySubtitleEdits(cues, 0, 150, [
    {sceneId: 'canh-1', cueIndex: 5, text: 'Không có cue này'},
    {sceneId: 'canh-1', cueIndex: 0, startSec: 2, endSec: 1},
    {sceneId: 'canh-1', cueIndex: 1, startSec: 10},
  ], 'canh-1');
  assert.equal(bad.cues[0].text, 'Cũ');
  assert.equal(bad.cues[1].start, 50);
  assert.equal(bad.warnings.length, 3);
});
test('phụ đề: hộp dưới cùng không rơi vào vùng caption TikTok', () => {
  assert.deepEqual(subtitleBox(1, 'bottom'), {yMin: 744, yMax: 787});
  assert.deepEqual(subtitleBox(2, 'bottom'), {yMin: 730, yMax: 798});
  assert.equal(subtitleSafeZoneWarnings(1, 'bottom', 'canh-1').length, 0);
  assert.equal(subtitleSafeZoneWarnings(2, 'bottom', 'canh-1').length, 0);
  assert.equal(subtitleSafeZoneWarnings(2, 'top', 'canh-1').length, 0);
});
test('phụ đề: đủ 7 preset, karaoke là alias của tô từ', () => {
  assert.equal(Object.keys(SUBTITLE_PRESETS).length, 7);
  assert.equal(SUBTITLE_PRESETS.karaoke.wordHighlight, true);
  assert.equal(SUBTITLE_PRESETS['word-highlight'].wordHighlight, true);
  assert.equal(SUBTITLE_PRESETS.kinetic.kinetic, true);
  assert.equal(SUBTITLE_PRESETS['dialogue-focus'].speakerChip, true);
  assert.equal(SUBTITLE_PRESETS.cinematic.wordHighlight, false);
});

// --- Manifest: audio + phụ đề, manifest cũ vẫn đọc được ---
test('manifest: cấu hình audio/phụ đề mặc định, manifest cũ không có field vẫn đọc được', () => {
  const manifest = createManifest(tomorrow);
  assert.equal(manifest.audio.narrationVolume, 1);
  assert.equal(manifest.audio.ducking.enabled, true);
  assert.equal(manifest.audio.ducking.amount, 0.74);
  assert.equal(manifest.subtitles.preset, 'cinematic');
  assert.equal(manifest.subtitles.position, 'bottom');
  assert.deepEqual(manifest.subtitles.edits, []);
  const old = JSON.parse(JSON.stringify(manifest)) as Record<string, unknown>;
  delete old.audio; delete old.subtitles;
  const parsed = validateManifest(old);
  assert.equal(parsed.audio.musicVolume, 1);
  assert.equal(parsed.subtitles.preset, 'cinematic');
  assert.throws(() => validateManifest({...manifest, audio: {...manifest.audio, musicVolume: 2}}), /musicVolume/);
  const custom = createManifest(tomorrow, {
    audio: {musicVolume: 0.5, ducking: {enabled: false, amount: 0.5, attackSec: 0.2, releaseSec: 0.4}},
    subtitles: {preset: 'kinetic', fontAssetId: '', position: 'top', edits: [{sceneId: 'canh-1', cueIndex: 0, text: 'Sửa'}]},
  });
  assert.equal(custom.audio.musicVolume, 0.5);
  assert.equal(custom.audio.ducking.enabled, false);
  assert.equal(custom.subtitles.preset, 'kinetic');
  assert.equal(custom.subtitles.position, 'top');
  assert.equal(custom.subtitles.edits.length, 1);
});

// --- Giọng riêng từng nhân vật: nhân vật tự tạo thắng nhân vật gốc ---
test('giọng nhân vật: map đúng từ Character Bible, nhân vật tự tạo thắng gốc', () => {
  const now = new Date().toISOString();
  const base: Character = {
    id: 'builtin-student', name: 'Minh', basePerson: 'student', description: '', hair: '', clothing: '',
    palette: [], bodyProportions: {height: 1, width: 1, head: 1},
    voiceProfile: {profile: 'bright', edgeVoice: 'vi-VN-HoaiMyNeural'},
    mode: 'svg', spriteCols: 4, spriteRows: 1, spriteFps: 8, layers: {}, expressions: {}, poses: {},
    builtin: true, createdAt: now, updatedAt: now,
  };
  const custom: Character = {...base, id: 'char-x', builtin: false, voiceProfile: {profile: 'narrator', edgeVoice: 'vi-VN-NamMinhNeural'}};
  const map = characterVoiceMap([base, custom]);
  assert.equal(map.get('student'), 'vi-VN-NamMinhNeural');
  assert.equal(characterVoiceMap([]).size, 0);
});

// --- Tích hợp: prepareAudio với cấu hình mixer mới, thời lượng không đổi ---
test('audio: prepareAudio với volume + ducking tắt vẫn ra đúng thời lượng và báo cáo trộn', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'twist-audio-'));
  try {
    const story = validateStory({...tomorrow, twists: [], scenes: tomorrow.scenes.slice(0, 2).map(s => ({...s, seconds: 1.5}))});
    const result = await prepareAudio(story, dir, join(dir, 'cache'), {}, () => {}, undefined, {
      audioConfig: {musicVolume: 0.5, ducking: {enabled: false, amount: 0.74, attackSec: 0.16, releaseSec: 0.16}},
    });
    assert.ok(result.report);
    assert.ok(result.report.peakDb < -0.5);
    assert.ok(result.report.rmsDb < 0);
    assert.ok(result.report.durationSec > 0);
    assert.ok(result.report.silenceSec >= 0);
    assert.ok(result.report.trackPeaks.narration > 0 || result.report.trackPeaks.dialogue > 0);
    assert.ok((await readFile(join(dir, 'mix.wav'))).includes(Buffer.from('WAVE')));
    assert.ok(subtitlesVtt(result.film).startsWith('WEBVTT'));
  } finally { await rm(dir, {recursive: true, force: true}); }
});
