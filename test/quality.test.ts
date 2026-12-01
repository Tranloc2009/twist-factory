import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {tomorrow} from '../src/examples.ts';
import type {Film,Shot,Story} from '../src/schema.ts';
import {checkCuesForQc,inspectContactFrames,longestStaticRunSec,runQualityControl,validateStoryboard} from '../src/quality.ts';
import {audioInputHash,coverHash,diffSceneInputs,lookupSegment,planRender,pruneRenderCache,renderCacheStats,sceneVideoHash,sceneVideoInputs,storeSegment} from '../src/incremental.ts';
import type {RenderSettings} from '../src/incremental.ts';
import {encodePngRgb} from '../src/render.ts';

function makeFilm(story: Story = tomorrow): Film {
  return {
    story,
    shots: story.scenes.map((s, i) => ({...s, start: i * 100, frames: 100,
      cues: [{start: i * 100, end: i * 100 + 50, text: 'Xin chào các bạn'}]})),
    frames: story.scenes.length * 100,
  };
}

const settings: RenderSettings = {quality: 'standard', fps: 30, preview: false, crf: 19};

// --- Storyboard validation -------------------------------------------------------
test('storyboard: phim mẫu không lỗi', () => {
  const result = validateStoryboard(tomorrow);
  assert.deepEqual(result.errors, []);
});

test('storyboard: trùng mã cảnh, twist sai tham chiếu, clue sau twist đều là lỗi', () => {
  const dup = {...tomorrow, scenes: [tomorrow.scenes[0], {...tomorrow.scenes[1], id: tomorrow.scenes[0].id}, ...tomorrow.scenes.slice(2)]};
  assert.match(validateStoryboard(dup).errors.join(' '), /trùng/);
  const badTwist = {...tomorrow, twists: [{...tomorrow.twists[0], scene: 'khong-co'}]};
  assert.match(validateStoryboard(badTwist).errors.join(' '), /không có thật/);
  const lateClue = {...tomorrow, twists: [{...tomorrow.twists[0], clueScenes: [tomorrow.twists[0].scene]}]};
  assert.match(validateStoryboard(lateClue).errors.join(' '), /trước đó/);
  const wrongOrder = {...tomorrow, twists: [tomorrow.twists[1], tomorrow.twists[0]]};
  assert.match(validateStoryboard(wrongOrder).errors.join(' '), /Thứ tự plot twist sai/);
});

test('storyboard: thiếu hook/kết, thiếu visual, cảnh câm chỉ là cảnh báo', () => {
  const noHook = {...tomorrow, scenes: [{...tomorrow.scenes[0], beat: 'setup' as const}, ...tomorrow.scenes.slice(1)]};
  assert.match(validateStoryboard(noHook).warnings.join(' '), /hook/);
  const noEnding = {...tomorrow, scenes: [...tomorrow.scenes.slice(0, -1), {...tomorrow.scenes.at(-1)!, beat: 'reveal' as const}]};
  assert.match(validateStoryboard(noEnding).warnings.join(' '), /ending/);
  const noVisual = {...tomorrow, scenes: [{...tomorrow.scenes[0], visual: ''}, ...tomorrow.scenes.slice(1)]};
  assert.match(validateStoryboard(noVisual).warnings.join(' '), /chỉ dẫn hình ảnh/);
  const silent = {...tomorrow, scenes: [{...tomorrow.scenes[0], narration: '', dialogue: []}, ...tomorrow.scenes.slice(1)]};
  assert.match(validateStoryboard(silent).warnings.join(' '), /không có lời kể lẫn thoại/);
});

test('storyboard: phim không có cảnh thì chỉ cảnh báo, không lỗi', () => {
  const result = validateStoryboard({...tomorrow, scenes: []});
  assert.deepEqual(result.errors, []);
  assert.equal(result.warnings.length, 1);
});

// --- Phụ đề (QC) ------------------------------------------------------------------
test('phụ đề QC: chồng lấn và ngoài cảnh là lỗi, dài quá 2 dòng là cảnh báo', () => {
  const shot: Shot = {...tomorrow.scenes[0], start: 0, frames: 100, cues: [
    {start: 0, end: 50, text: 'Câu một'},
    {start: 40, end: 80, text: 'Câu hai chồng lấn'},
    {start: 90, end: 150, text: 'Câu ba vượt ra ngoài cảnh'},
    {start: 60, end: 70, text: 'Một câu thoại rất dài vượt quá ba mươi hai ký tự mỗi dòng và dài tới ba dòng'},
  ]};
  const result = checkCuesForQc(shot);
  assert.match(result.errors.join(' '), /chồng lấn/);
  assert.match(result.errors.join(' '), /ngoài giới hạn/);
  assert.match(result.warnings.join(' '), /dài quá 2 dòng/);
});

// --- Thống kê khung hình -----------------------------------------------------------
test('đứng yên: chuỗi mẫu chênh lệch thấp dài nhất tính đúng giây', () => {
  // 4 mẫu/giây: 12 mẫu đứng yên liên tiếp (sau mẫu đầu) = 3 giây.
  const stats = {brightness: [100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100], frameDiff: [0, 0.1, 0.2, 0.1, 0.3, 0.2, 0.1, 0.4, 0.2, 0.1, 0.3, 0.2, 0.1, 5], sampleFps: 4};
  assert.equal(longestStaticRunSec(stats), 3);
  const moving = {brightness: [100, 101, 99], frameDiff: [0, 5, 6], sampleFps: 4};
  assert.equal(longestStaticRunSec(moving), 0);
});

// --- Kiểm tra contact sheet ---------------------------------------------------------
test('contact sheet: phát hiện khung lặp và khung một màu', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'twist-qc-frames-'));
  try {
    const red = Buffer.alloc(270 * 480 * 3);
    for (let i = 0; i < red.length; i += 3) { red[i] = 200; red[i + 1] = 30; red[i + 2] = 30; }
    const blue = Buffer.alloc(270 * 480 * 3);
    for (let i = 0; i < blue.length; i += 3) { blue[i] = 30; blue[i + 1] = 30; blue[i + 2] = 200; }
    await writeFile(join(dir, 'canh-1.png'), encodePngRgb(red, 270, 480));
    await writeFile(join(dir, 'canh-2.png'), encodePngRgb(red, 270, 480)); // giống hệt canh-1
    await writeFile(join(dir, 'canh-3.png'), encodePngRgb(blue, 270, 480));
    const result = await inspectContactFrames(dir);
    assert.equal(result.framesChecked, 3);
    assert.equal(result.frames[1].duplicateOf, 'canh-1.png');
    assert.equal(result.frames[0].flat, true);
    assert.match(result.warnings.join(' '), /giống hệt/);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});

test('contact sheet: thư mục trống thì cảnh báo, không crash', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'twist-qc-empty-'));
  try {
    const result = await inspectContactFrames(dir);
    assert.equal(result.framesChecked, 0);
    assert.match(result.warnings.join(' '), /Không có khung đại diện/);
  } finally {
    await rm(dir, {recursive: true, force: true});
  }
});

// --- Báo cáo QC tổng hợp -------------------------------------------------------------
function fakeTechnical(overrides: Record<string, unknown> = {}) {
  return {
    pass: true,
    checks: {mp4: true, h264: true, dimensions: true, fps: true, duration: true, aac: true, audioMeasured: true, peak: true, voiceSignal: true, subtitles: true, decodedFrames: true, noUnintendedBlack: true, motionPresent: true},
    width: 1080, height: 1920, duration: 50.2, fps: '30/1', durationExpected: 50.2,
    peakDbPreEncode: -1.5, encodedPeakDb: -1.2, spokenClips: 17, cueCount: 17,
    samples: 200, blackSamples: 0, movingSamples: 150,
    brightness: Array.from({length: 200}, () => 90),
    frameDiff: [0, ...Array.from({length: 199}, () => 5)],
    artistic: {},
    ...overrides,
  };
}

test('QC tổng hợp: phim tốt thì pass, có checklist cần mắt người', async () => {
  const framesDir = await mkdtemp(join(tmpdir(), 'twist-qc-frames2-'));
  try {
    const film = makeFilm();
    const report = await runQualityControl({file: '/tmp/final.mp4', film,
      audio: {peakDb: -1.5, spokenClips: 17, report: {warnings: []}},
      technical: fakeTechnical(), framesDir, assetWarnings: [], preview: false});
    assert.equal(report.pass, true);
    assert.deepEqual(report.mandatoryFailed, []);
    assert.equal(report.checks.noFrozenFrames, true);
    assert.equal(report.checks.storyboardValid, true);
    assert.equal(report.checks.subtitlesValid, true);
    assert.ok(report.humanReview.length >= film.shots.length);
    assert.ok(report.humanReview.some(item => item.topic === 'Bố cục & nhân vật'));
  } finally {
    await rm(framesDir, {recursive: true, force: true});
  }
});

test('QC tổng hợp: lỗi storyboard thì fail, cảnh báo thì vẫn pass', async () => {
  const framesDir = await mkdtemp(join(tmpdir(), 'twist-qc-frames3-'));
  try {
    const badStory = {...tomorrow, scenes: [tomorrow.scenes[0], {...tomorrow.scenes[1], id: tomorrow.scenes[0].id}, ...tomorrow.scenes.slice(2)]};
    const bad = await runQualityControl({file: '/tmp/final.mp4', film: makeFilm(badStory),
      audio: {peakDb: -1.5, spokenClips: 17}, technical: fakeTechnical(), framesDir, preview: false});
    assert.equal(bad.pass, false);
    assert.ok(bad.mandatoryFailed.includes('storyboardValid'));
    assert.match(bad.storyboard.errors.join(' '), /trùng/);
    // Đứng yên 3 giây → fail check noFrozenFrames.
    const frozen = await runQualityControl({file: '/tmp/final.mp4', film: makeFilm(),
      audio: {peakDb: -1.5, spokenClips: 17},
      technical: fakeTechnical({brightness: Array.from({length: 200}, () => 90),
        frameDiff: [0, ...Array.from({length: 199}, (_, i) => (i < 12 ? 0.1 : 5))]}),
      framesDir, preview: false});
    assert.equal(frozen.pass, false);
    assert.ok(frozen.mandatoryFailed.includes('noFrozenFrames'));
    assert.equal(frozen.visual.longestFrozenSec, 3);
  } finally {
    await rm(framesDir, {recursive: true, force: true});
  }
});

// --- Hash render tăng dần --------------------------------------------------------------
test('hash cảnh: đổi 1 cảnh thì chỉ hash cảnh đó đổi', () => {
  const film = makeFilm();
  const base = film.shots.map(s => sceneVideoHash(film, s, settings));
  const changed = makeFilm();
  changed.shots[1] = {...changed.shots[1], location: 'street'};
  const next = changed.shots.map(s => sceneVideoHash(changed, s, settings));
  assert.equal(next[0], base[0]);
  assert.notEqual(next[1], base[1]);
  assert.equal(next[2], base[2]);
});

test('hash cảnh: đổi text phụ đề chỉ đổi hash cảnh chứa cue đó', () => {
  const film = makeFilm();
  const base = film.shots.map(s => sceneVideoHash(film, s, settings));
  const changed = makeFilm();
  changed.shots[2] = {...changed.shots[2], cues: [{start: 200, end: 250, text: 'Phụ đề đã sửa'}]};
  const next = changed.shots.map(s => sceneVideoHash(changed, s, settings));
  assert.equal(next[0], base[0]);
  assert.equal(next[1], base[1]);
  assert.notEqual(next[2], base[2]);
});

test('diff input: nói rõ đổi bối cảnh hay phụ đề', () => {
  const film = makeFilm();
  const prev = sceneVideoInputs(film, film.shots[0], settings);
  const changed = makeFilm();
  changed.shots[0] = {...changed.shots[0], location: 'street', cues: [{start: 0, end: 50, text: 'Đổi rồi'}]};
  const next = sceneVideoInputs(changed, changed.shots[0], settings);
  const labels = diffSceneInputs(prev, next);
  assert.ok(labels.includes('bối cảnh'));
  assert.ok(labels.includes('phụ đề (text/timing)'));
  assert.deepEqual(diffSceneInputs(prev, prev), []);
});

test('hash audio: đổi volume nhạc thì hash đổi, giữ nguyên thì hash giữ nguyên', () => {
  const base = {
    story: tomorrow, voiceProvider: 'edge:vi',
    characterVoices: [['student', 'vi-VN-NamMinhNeural']] as [string, string][],
    audioConfig: {narrationVolume: 1, musicVolume: 0.5},
    subtitleEdits: [], musicAsset: null, sfxAssets: [], audioImports: [], pacingProfile: 'fast-mystery',
  };
  const same = audioInputHash(base);
  assert.equal(audioInputHash(base), same);
  assert.notEqual(audioInputHash({...base, audioConfig: {narrationVolume: 1, musicVolume: 0.8}}), same);
  assert.notEqual(audioInputHash({...base, musicAsset: {id: 'm1', sha256: 'a'.repeat(64)}}), same);
});

test('hash cover: đổi tiêu đề thì hash đổi, giữ nguyên thì giữ nguyên', () => {
  const base = {title: 'Tin nhắn từ ngày mai', color: '#FFFFFF', position: 'bottom', frameSeconds: 12, fontAssetId: '', videoHash: 'abc'};
  assert.equal(coverHash(base), coverHash(base));
  assert.notEqual(coverHash({...base, title: 'Tiêu đề khác'}), coverHash(base));
  assert.notEqual(coverHash({...base, videoHash: 'def'}), coverHash(base));
});

test('plan render: cache trống thì dựng toàn phim, đủ cache thì dùng lại', async () => {
  const base = await mkdtemp(join(tmpdir(), 'twist-cache-'));
  try {
    const film = makeFilm();
    const empty = await planRender(film, settings, {cacheBase: base});
    assert.equal(empty.video, 'full');
    assert.equal(empty.reused, 0);
    // Giả lập 1 segment đã có trong cache: tạo file theo đúng hash của cảnh 1.
    const hash = empty.scenes[0].hash;
    await mkdir(join(base, 'render-cache', 'segments'), {recursive: true});
    await writeFile(join(base, 'render-cache', 'segments', hash + '.mp4'), Buffer.from('fake-segment'));
    const partial = await planRender(film, settings, {cacheBase: base});
    assert.equal(partial.video, 'segments');
    assert.equal(partial.reused, 1);
    assert.equal(partial.toRender, film.shots.length - 1);
    assert.equal(partial.scenes[0].cached, true);
    assert.match(partial.summary.join(' '), /dùng lại 1\/6 cảnh từ cache/);
    // Đủ cache cho mọi cảnh → dùng lại toàn bộ.
    for (const scene of partial.scenes.filter(s => !s.cached)) {
      await writeFile(join(base, 'render-cache', 'segments', scene.hash + '.mp4'), Buffer.from('fake-segment'));
    }
    const full = await planRender(film, settings, {cacheBase: base});
    assert.equal(full.video, 'reuse');
    assert.equal(full.reused, film.shots.length);
  } finally {
    await rm(base, {recursive: true, force: true});
  }
});

test('segment cache: lưu, tra cứu, dọn theo giới hạn dung lượng', async () => {
  const base = await mkdtemp(join(tmpdir(), 'twist-cache2-'));
  try {
    const tmp1 = join(base, 'seg1.mp4');
    const tmp2 = join(base, 'seg2.mp4');
    await writeFile(tmp1, Buffer.alloc(100, 1));
    await writeFile(tmp2, Buffer.alloc(100, 2));
    const p1 = await storeSegment('a'.repeat(64), 'canh-1', 100, tmp1, base);
    await storeSegment('b'.repeat(64), 'canh-2', 100, tmp2, base);
    assert.equal(await lookupSegment('a'.repeat(64), base), p1);
    assert.equal(await lookupSegment('c'.repeat(64), base), null);
    const stats = await renderCacheStats(base);
    assert.equal(stats.segments, 2);
    assert.equal(stats.bytes, 200);
    // Giới hạn 150 byte → xoá segment cũ nhất (canh-1, lastUsedAt cũ hơn do
    // lookup vừa chạm vào canh-1? lookup cập nhật lastUsedAt của canh-1 nên
    // canh-2 cũ hơn và bị xoá trước — kiểm tra theo hành vi thật này).
    const pruned = await pruneRenderCache(150, base);
    assert.equal(pruned.removed, 1);
    assert.equal(pruned.freedBytes, 100);
    assert.equal((await renderCacheStats(base)).segments, 1);
    assert.equal(await readFile(join(base, 'render-cache', 'index.json'), 'utf8').then(t => Object.keys(JSON.parse(t)).length), 1);
  } finally {
    await rm(base, {recursive: true, force: true});
  }
});
